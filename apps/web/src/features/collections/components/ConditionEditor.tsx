'use client';

import {
  COLLECTION_CONDITIONS,
  type CollectionMatchType,
  type CollectionRelation,
  isValuelessRelation,
  PRODUCT_STATUSES,
  type ProductFacetsResponse,
  type ProductStatus,
  WEIGHT_UNITS,
  type WeightUnit,
} from '@erp/contracts';
import CloseIcon from '@mui/icons-material/Close';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CategoryPicker from '@/features/products/components/CategoryPicker';
import { PRODUCT_STATUS_LABELS, WEIGHT_UNIT_LABELS } from '@/features/products/product-labels';
import { CONDITION_LABELS, relationLabel } from '../collection-labels';
import { type ConditionDraft, withRelation } from './collection-form-state';

type Props = {
  tenant: string;
  condition: ConditionDraft;
  onChange: (condition: ConditionDraft) => void;
  onRemove: () => void;
  currency: string;
  facets: ProductFacetsResponse;
  /** Nombre de las categorías ya elegidas (GID -> nombre) y cómo agregar el de una nueva. */
  categoryNames: Record<string, string>;
  onCategoryName: (id: string, name: string) => void;
  error?: string;
  disabled?: boolean;
};

/** Una condición: "Precio · es menor que · USD 800". */
export default function ConditionEditor(props: Props) {
  const { condition, onChange, onRemove, error, disabled } = props;
  const label = CONDITION_LABELS[condition.field];
  return (
    <Box role="group" aria-label={`Condición: ${label}`} sx={{ border: 1, borderColor: error ? 'error.main' : 'divider', borderRadius: 1.5, p: 1.5 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        {!disabled && (
          <IconButton size="small" onClick={onRemove} aria-label={`Quitar condición ${label}`} sx={{ mr: -0.5 }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        )}
      </Stack>
      <Stack spacing={1}>
        <TextField
          select
          size="small"
          fullWidth
          value={condition.relation}
          onChange={(e) => onChange(withRelation(condition, e.target.value as CollectionRelation))}
          disabled={disabled}
          slotProps={{ htmlInput: { 'aria-label': `Comparación de ${label}` } }}
        >
          {COLLECTION_CONDITIONS[condition.field].relations.map((r) => (
            <MenuItem key={r} value={r}>
              {relationLabel(condition.field, r)}
            </MenuItem>
          ))}
        </TextField>
        {!isValuelessRelation(condition.relation) && <ValueField {...props} />}
        {condition.values.length > 1 && (
          <TextField
            select
            size="small"
            fullWidth
            value={condition.valuesMatch}
            onChange={(e) => onChange({ ...condition, valuesMatch: e.target.value as CollectionMatchType })}
            disabled={disabled}
            slotProps={{ htmlInput: { 'aria-label': `Valores de ${label}` } }}
          >
            <MenuItem value="ANY">Basta con uno de estos valores</MenuItem>
            <MenuItem value="ALL">Debe cumplirse con todos los valores</MenuItem>
          </TextField>
        )}
      </Stack>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Box>
  );
}

function ValueField({ tenant, condition, onChange, currency, facets, categoryNames, onCategoryName, error, disabled }: Props) {
  const label = `Valor de ${CONDITION_LABELS[condition.field]}`;
  const setValues = (values: string[]) => onChange({ ...condition, values });
  const [value = ''] = condition.values;
  const { kind } = COLLECTION_CONDITIONS[condition.field];

  if (kind === 'category') {
    return (
      <Stack spacing={1}>
        {condition.values.length > 0 && (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
            {condition.values.map((id) => (
              <Chip
                key={id}
                size="small"
                label={categoryNames[id] ?? id.split('/').pop()}
                onDelete={disabled ? undefined : () => setValues(condition.values.filter((v) => v !== id))}
              />
            ))}
          </Stack>
        )}
        <CategoryPicker
          tenant={tenant}
          value={null}
          label={null}
          help={null}
          placeholder={condition.values.length > 0 ? 'Agregar otra categoría' : 'Elige una categoría'}
          onChange={(category) => {
            if (!category) return;
            onCategoryName(category.id, category.name);
            setValues([...new Set([...condition.values, category.id])]);
          }}
          disabled={disabled}
        />
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={condition.includeDescendants}
              onChange={(e) => onChange({ ...condition, includeDescendants: e.target.checked })}
              disabled={disabled}
            />
          }
          label={<Typography variant="body2">Incluir subcategorías</Typography>}
        />
      </Stack>
    );
  }

  if (kind === 'status' || kind === 'text') {
    const isStatus = kind === 'status';
    const suggestions = { PRODUCT_TAG: facets.tags, PRODUCT_TYPE: facets.productTypes, PRODUCT_VENDOR: facets.vendors } as Partial<Record<string, string[]>>;
    return (
      <Autocomplete
        multiple
        freeSolo={!isStatus}
        autoSelect={!isStatus} // lo escrito queda como valor al salir del campo, sin exigir Enter
        size="small"
        disabled={disabled}
        options={isStatus ? [...PRODUCT_STATUSES] : (suggestions[condition.field] ?? [])}
        value={condition.values}
        onChange={(_, values) => setValues(values.map((v) => v.trim()).filter(Boolean))}
        getOptionLabel={(v) => (isStatus ? (PRODUCT_STATUS_LABELS[v as ProductStatus]?.label ?? v) : v)}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={value ? undefined : isStatus ? 'Elige un estado' : 'Escribe y presiona Enter'}
            error={!!error}
            slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label } }}
          />
        )}
      />
    );
  }

  // Números: un solo valor.
  const number = (
    <TextField
      size="small"
      fullWidth
      value={value}
      onChange={(e) => setValues(e.target.value.trim() === '' ? [] : [e.target.value.replace(',', '.')])}
      disabled={disabled}
      error={!!error}
      placeholder={kind === 'integer' ? '0' : '0.00'}
      slotProps={{
        htmlInput: { 'aria-label': label, inputMode: kind === 'integer' ? 'numeric' : 'decimal' },
        input: kind === 'money' ? { startAdornment: <InputAdornment position="start">{currency}</InputAdornment> } : undefined,
      }}
    />
  );
  if (kind !== 'weight') return number;
  return (
    <Stack direction="row" spacing={1}>
      {number}
      <TextField
        select
        size="small"
        value={condition.unit}
        onChange={(e) => onChange({ ...condition, unit: e.target.value as WeightUnit })}
        disabled={disabled}
        sx={{ width: 90, flexShrink: 0 }}
        slotProps={{ htmlInput: { 'aria-label': 'Unidad de peso' } }}
      >
        {WEIGHT_UNITS.map((u) => (
          <MenuItem key={u} value={u}>
            {WEIGHT_UNIT_LABELS[u]}
          </MenuItem>
        ))}
      </TextField>
    </Stack>
  );
}
