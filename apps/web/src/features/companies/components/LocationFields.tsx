'use client';

import { type CompanyAddress, PAYMENT_TERMS_TEMPLATES } from '@erp/contracts';
import AddCircleOutlinedIcon from '@mui/icons-material/AddCircleOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';
import AddressDialog from '@/features/customers/components/AddressDialog';
import type { AddressDraft } from '@/features/customers/components/customer-form-state';
import { companyAddressLines } from '../company-labels';
import CustomerPicker from './CustomerPicker';
import { fromAddressDraft, type LocationDraft, toAddressDraft } from './location-form-state';

/** Sección como en Shopify: título afuera y la tarjeta debajo. */
export function Section({ title, description, action, children }: { title?: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box component="section">
      {(title || action) && (
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: description ? 0.5 : 1, minHeight: 32 }}>
          {title && (
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
              {title}
            </Typography>
          )}
          {action}
        </Stack>
      )}
      {description && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
          {description}
        </Typography>
      )}
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
        {children}
      </Paper>
    </Box>
  );
}

type Errors = Partial<Record<keyof LocationDraft, string>>;

type Props = {
  tenant: string;
  /** Tienda de la empresa (los clientes deben ser de ella); null = solo del ERP. */
  shopId: number | null;
  value: LocationDraft;
  onChange: (patch: Partial<LocationDraft>) => void;
  errors?: Errors;
  disabled?: boolean;
  /** "Nueva empresa": la sucursal toma el nombre de la empresa y sus clientes salen del contacto principal. */
  embedded?: boolean;
};

/** Dirección de una sucursal: "Agregar dirección >" o la dirección en líneas (clic para editar). */
function AddressBox({ address, onClick, disabled, error }: { address: CompanyAddress | null; onClick: () => void; disabled?: boolean; error?: string }) {
  return (
    <>
      <ButtonBase
        onClick={onClick}
        disabled={disabled}
        aria-label={address ? 'Editar dirección' : 'Agregar dirección'}
        sx={{
          width: '100%',
          justifyContent: 'space-between',
          textAlign: 'left',
          border: 1,
          borderColor: error ? 'error.main' : 'divider',
          borderRadius: 2,
          px: 2,
          py: 1.5,
          gap: 2,
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        {address ? (
          <Box>
            {companyAddressLines(address).map((line) => (
              <Typography key={line} variant="body2">
                {line}
              </Typography>
            ))}
          </Box>
        ) : (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <AddCircleOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
            <Typography variant="body2">Agregar dirección</Typography>
          </Stack>
        )}
        <ChevronRightIcon fontSize="small" sx={{ color: 'text.secondary' }} />
      </ButtonBase>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </>
  );
}

/** Lo de una sucursal: dirección, identificación, clientes, condiciones de pago, pago e impuestos. */
export default function LocationFields({ tenant, shopId, value, onChange, errors = {}, disabled, embedded }: Props) {
  // El borrador se crea al abrir (si se creara en cada render, el diálogo empezaría de nuevo).
  const [editing, setEditing] = useState<{ kind: 'shipping' | 'billing'; draft: AddressDraft; isNew: boolean } | null>(null);
  const open = (kind: 'shipping' | 'billing') => setEditing({ kind, draft: toAddressDraft(value[kind]), isNew: !value[kind] });

  const saveAddress = (draft: AddressDraft) => {
    onChange({ [editing!.kind]: fromAddressDraft(draft) });
    setEditing(null);
  };

  const address = (
    <Stack spacing={1.5}>
      <AddressBox address={value.shipping} onClick={() => open('shipping')} disabled={disabled} error={errors.shipping} />
      <FormControlLabel
        control={<Checkbox checked={value.billingSame} onChange={(e) => onChange({ billingSame: e.target.checked })} disabled={disabled} />}
        label="La dirección de facturación es la misma que la de envío"
      />
      {!value.billingSame && (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
            Dirección de facturación
          </Typography>
          <AddressBox address={value.billing} onClick={() => open('billing')} disabled={disabled} error={errors.billing} />
        </Box>
      )}
    </Stack>
  );

  const idField = (
    <TextField
      label="Identificación de la sucursal"
      value={value.externalId}
      onChange={(e) => onChange({ externalId: e.target.value })}
      error={!!errors.externalId}
      helperText={errors.externalId ?? 'Introduce una identificación externa existente o crea una identificación única.'}
      disabled={disabled}
      slotProps={{ htmlInput: { maxLength: 100 } }}
      fullWidth
    />
  );

  const clear = (
    <Button
      size="small"
      disabled={disabled || (!value.shipping && !value.billing)}
      onClick={() => onChange({ shipping: null, billing: null, billingSame: true })}
    >
      Limpiar
    </Button>
  );

  return (
    <>
      {embedded ? (
        <Section
          title="Sucursal"
          description="Agrega una sucursal a esta empresa. Aquí enviarás los productos. Cada sucursal puede tener su configuración de pago e impuestos. Podrás agregar más sucursales más adelante."
        >
          <Stack spacing={2}>
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Dirección de envío
              </Typography>
              {clear}
            </Stack>
            {address}
            {idField}
          </Stack>
        </Section>
      ) : (
        <>
          <Section title="Dirección de envío" action={clear}>
            {address}
          </Section>
          <Section title="Información de la sucursal">
            <Stack spacing={2}>
              <TextField
                label="Nombre de la sucursal"
                value={value.name}
                onChange={(e) => onChange({ name: e.target.value })}
                error={!!errors.name}
                helperText={errors.name ?? 'Los clientes lo usan para identificar para qué sucursal es un pedido. Ejemplo: Centro'}
                disabled={disabled}
                required
                slotProps={{ htmlInput: { maxLength: 255 } }}
                fullWidth
              />
              {idField}
            </Stack>
          </Section>
          <Section title="Clientes">
            <CustomerPicker
              multiple
              tenant={tenant}
              shopId={shopId}
              label="Clientes"
              helperText="Agrega un cliente para que pueda realizar pedidos para esta sucursal."
              value={value.contacts}
              onChange={(contacts) => onChange({ contacts })}
              disabled={disabled}
            />
          </Section>
        </>
      )}

      <Section title="Condiciones de pago">
        <TextField
          select
          label="Condiciones de pago"
          value={value.paymentTermsTemplateGid}
          onChange={(e) => onChange({ paymentTermsTemplateGid: e.target.value })}
          disabled={disabled}
          fullWidth
        >
          <MenuItem value="">Sin condiciones de pago</MenuItem>
          {PAYMENT_TERMS_TEMPLATES.map((t) => (
            <MenuItem key={t.gid} value={t.gid}>
              {t.label}
            </MenuItem>
          ))}
        </TextField>
      </Section>

      <Section title="Pago">
        <Stack spacing={1}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            Enviar a dirección
          </Typography>
          <FormControlLabel
            control={<Checkbox checked={value.editableShippingAddress} onChange={(e) => onChange({ editableShippingAddress: e.target.checked })} disabled={disabled} />}
            label="Permitir a los clientes enviar a cualquier dirección de un solo uso"
          />
          <Typography id="checkout-mode" variant="body2" sx={{ fontWeight: 600, pt: 1 }}>
            Envío de pedidos
          </Typography>
          <RadioGroup aria-labelledby="checkout-mode" value={value.checkoutToDraft ? 'draft' : 'auto'} onChange={(e) => onChange({ checkoutToDraft: e.target.value === 'draft' })}>
            <FormControlLabel
              value="auto"
              disabled={disabled}
              control={<Radio />}
              label={
                <Box>
                  <Typography variant="body2">Enviar pedidos automáticamente</Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Los pedidos sin dirección de envío se enviarán como pedidos preliminares
                  </Typography>
                </Box>
              }
            />
            <FormControlLabel value="draft" disabled={disabled} control={<Radio />} label="Enviar todos los pedidos como borradores para revisar" />
          </RadioGroup>
        </Stack>
      </Section>

      <Section title="Información fiscal">
        <Stack spacing={2}>
          <TextField
            label="ID fiscal"
            value={value.taxRegistrationId}
            onChange={(e) => onChange({ taxRegistrationId: e.target.value })}
            error={!!errors.taxRegistrationId}
            helperText={errors.taxRegistrationId}
            disabled={disabled}
            slotProps={{ htmlInput: { maxLength: 100 } }}
            fullWidth
          />
          <TextField
            select
            label="Configuración fiscal"
            value={value.taxExempt ? 'exempt' : 'collect'}
            onChange={(e) => onChange({ taxExempt: e.target.value === 'exempt' })}
            disabled={disabled}
            fullWidth
          >
            <MenuItem value="collect">Recaudar impuestos</MenuItem>
            <MenuItem value="exempt">No recaudar impuestos</MenuItem>
          </TextField>
        </Stack>
      </Section>

      <AddressDialog
        address={editing?.draft ?? null}
        isNew={editing?.isNew ?? true}
        title={editing?.kind === 'billing' ? 'Dirección de facturación' : 'Dirección de envío'}
        companyLabel="Destinatario"
        requireStreet
        onClose={() => setEditing(null)}
        onSave={saveAddress}
      />
    </>
  );
}
