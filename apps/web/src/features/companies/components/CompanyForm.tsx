'use client';

import type { ShopOptionResponse } from '@erp/contracts';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import LinkButton from '@/components/ui/LinkButton';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createCompany } from '../api/companies.api';
import CustomerPicker from './CustomerPicker';
import LocationFields, { Section } from './LocationFields';
import { type ContactOption, emptyLocation, fieldOf, type LocationDraft, toLocationInput } from './location-form-state';

const ERP_ONLY = 0;

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers/companies */
  listPath: string;
  /** Tiendas conectadas donde se puede crear. */
  shops: Pick<ShopOptionResponse, 'id' | 'name'>[];
  /** Tienda elegida arriba (la empresa es de ella); null = "Todas las tiendas". */
  fixedShopId: number | null;
};

/** "Nueva empresa", como en Shopify: datos, contacto principal y su primera sucursal con pago e impuestos. */
export default function CompanyForm({ tenant, listPath, shops, fixedShopId }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [name, setName] = useState('');
  const [externalId, setExternalId] = useState('');
  const [shopId, setShopId] = useState<number>(fixedShopId ?? shops[0]?.id ?? ERP_ONLY);
  const [main, setMain] = useState<ContactOption | null>(null);
  const [location, setLocation] = useState<LocationDraft>(emptyLocation);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Al corregir un campo se quita su error. */
  const clear = (...keys: string[]) => setErrors((e) => (keys.some((k) => k in e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))) : e));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const scopeShopId = shopId === ERP_ONLY ? null : shopId;

  const save = async () => {
    if (!name.trim()) return setErrors({ companyName: 'Escribe el nombre de la empresa' });
    setSaving(true);
    setError(null);
    setErrors({});
    try {
      const created = await createCompany(tenant, {
        shopId: scopeShopId,
        name: name.trim(),
        externalId: externalId.trim() || null,
        mainContactCustomerId: main?.customerId ?? null,
        location: { ...toLocationInput(location), name: '', contactCustomerIds: [] },
      });
      notify('Empresa creada');
      router.push(`${listPath}/${created.id}`);
    } catch (e) {
      if (e instanceof ApiError) {
        const mapped: Record<string, string> = {};
        for (const [path, message] of Object.entries(e.fieldErrors)) {
          const field = fieldOf(path);
          if (field) mapped[field] ??= message;
        }
        setErrors(mapped);
        setError(e.message);
      } else setError('No se pudo crear la empresa');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack spacing={3} sx={{ maxWidth: 820, mx: 'auto', width: '100%' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <LinkButton href={listPath} aria-label="Volver a empresas" variant="outlined" sx={{ minWidth: 0, px: 1, borderRadius: 2 }}>
          <ArrowBackIcon fontSize="small" />
        </LinkButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
          Nueva empresa
        </Typography>
      </Stack>

      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Section>
        <Stack spacing={2}>
          <TextField
            label="Nombre de la empresa"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clear('companyName');
            }}
            error={!!errors.companyName}
            helperText={errors.companyName ?? 'Se mostrará en las cuentas de cliente y en la página de pago.'}
            required
            autoFocus
            disabled={saving}
            slotProps={{ htmlInput: { maxLength: 255 } }}
            fullWidth
          />
          <TextField
            label="Identificación de la empresa"
            value={externalId}
            onChange={(e) => {
              setExternalId(e.target.value);
              clear('companyExternalId');
            }}
            error={!!errors.companyExternalId}
            helperText={errors.companyExternalId ?? 'Agrega una identificación externa existente o crea una identificación única.'}
            disabled={saving}
            slotProps={{ htmlInput: { maxLength: 100 } }}
            fullWidth
          />
          {!fixedShopId && (
            <TextField
              select
              label="Tienda"
              value={shopId}
              onChange={(e) => {
                setShopId(Number(e.target.value));
                // Los clientes son de una tienda: al cambiarla, el contacto elegido ya no sirve.
                setMain(null);
              }}
              disabled={saving}
              helperText={shopId === ERP_ONLY ? 'Solo en el ERP: no se envía a Shopify.' : 'Se crea también en esta tienda de Shopify (B2B).'}
              fullWidth
            >
              {shops.map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {s.name}
                </MenuItem>
              ))}
              <MenuItem value={ERP_ONLY}>Solo en el ERP</MenuItem>
            </TextField>
          )}
        </Stack>
      </Section>

      <Section title="Contacto principal">
        <CustomerPicker
          tenant={tenant}
          shopId={scopeShopId}
          label="Contacto principal"
          helperText="Podrá hacer pedidos para la sucursal."
          value={main}
          onChange={setMain}
          disabled={saving}
        />
      </Section>

      <LocationFields embedded tenant={tenant} shopId={scopeShopId} value={location} onChange={(patch) => {
          setLocation((l) => ({ ...l, ...patch }));
          clear(...Object.keys(patch));
        }} errors={errors} disabled={saving} />

      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', pb: 4 }}>
        <LinkButton href={listPath} variant="outlined" disabled={saving}>
          Cancelar
        </LinkButton>
        <Button variant="contained" onClick={() => void save()} loading={saving}>
          Guardar
        </Button>
      </Stack>
    </Stack>
  );
}
