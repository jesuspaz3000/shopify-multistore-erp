import { type AxiosInstance, type AxiosRequestConfig, isAxiosError } from 'axios';
import { toApiError } from './errors';

export type Http = ReturnType<typeof createHttp>;

const RETRIES = 3;
const RETRY_DELAY_MS = 700;
/** La API no respondió porque no había conexión (reiniciando o cortada), no por tiempo de espera. */
const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ERR_NETWORK']);
const isConnectionError = (error: unknown) => isAxiosError(error) && !error.response && CONNECTION_CODES.has(error.code ?? '');

/**
 * Envuelve una instancia de axios con métodos tipados que devuelven directamente los datos
 * y lanzan siempre ApiError. Es el ÚNICO lugar con lógica de axios.
 */
export function createHttp(instance: AxiosInstance) {
  const request = async <T>(config: AxiosRequestConfig): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try {
        const { data } = await instance.request<T>(config);
        return data;
      } catch (error) {
        // Lecturas: si la API está reiniciando (no acepta conexiones), se reintenta unas veces.
        if (config.method === 'GET' && attempt <= RETRIES && isConnectionError(error)) {
          await new Promise((resolve) => setTimeout(resolve, attempt * RETRY_DELAY_MS));
          continue;
        }
        throw toApiError(error);
      }
    }
  };

  return {
    get: <T>(url: string, params?: object) => request<T>({ method: 'GET', url, params }),
    post: <T>(url: string, body?: unknown, options?: Pick<AxiosRequestConfig, 'timeout'>) =>
      request<T>({ method: 'POST', url, data: body, ...options }),
    put: <T>(url: string, body?: unknown) => request<T>({ method: 'PUT', url, data: body }),
    patch: <T>(url: string, body?: unknown) => request<T>({ method: 'PATCH', url, data: body }),
    delete: <T>(url: string) => request<T>({ method: 'DELETE', url }),
    /**
     * Descarga de un archivo generado por la API (POST con body): devuelve el archivo y su nombre
     * (de Content-Disposition). Si falla, el error llega como Blob: se lee como JSON para el mensaje.
     */
    download: async (url: string, body?: unknown, options?: Pick<AxiosRequestConfig, 'timeout'>): Promise<{ blob: Blob; filename: string | null }> => {
      try {
        const res = await instance.request<Blob>({ method: 'POST', url, data: body, responseType: 'blob', ...options });
        const disposition = String(res.headers['content-disposition'] ?? '');
        return { blob: res.data, filename: /filename="([^"]+)"/.exec(disposition)?.[1] ?? null };
      } catch (error) {
        if (isAxiosError(error) && error.response?.data instanceof Blob) {
          try {
            error.response.data = JSON.parse(await error.response.data.text());
          } catch {
            // Sin cuerpo JSON: se usa el mensaje genérico.
          }
        }
        throw toApiError(error);
      }
    },
    /** Subida de archivos (multipart): más tiempo que una petición normal (imágenes de hasta 20 MB). */
    upload: <T>(url: string, form: FormData, method: 'POST' | 'PUT' = 'POST') => request<T>({ method, url, data: form, timeout: 120_000 }),
  };
}
