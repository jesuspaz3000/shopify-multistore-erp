import { AxiosError, type AxiosInstance } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { createHttp } from './create-http';

const refused = () => new AxiosError('connect ECONNREFUSED', 'ECONNREFUSED');

describe('createHttp', () => {
  it('reintenta una lectura si la API aún no acepta conexiones', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockRejectedValueOnce(refused()).mockResolvedValueOnce({ data: { ok: true } });
    const pending = createHttp({ request } as unknown as AxiosInstance).get('/x');
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toEqual({ ok: true });
    expect(request).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('no reintenta escrituras (podrían repetirse)', async () => {
    const request = vi.fn().mockRejectedValue(refused());
    await expect(createHttp({ request } as unknown as AxiosInstance).post('/x')).rejects.toMatchObject({ message: 'No se pudo conectar con el servidor' });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
