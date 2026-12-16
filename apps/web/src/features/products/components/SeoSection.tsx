'use client';

import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { mediaSrc } from '../api/media.api';

const KINDS = {
  products: { hint: 'el producto', url: 'URL del producto' },
  collections: { hint: 'la colección', url: 'URL de la colección' },
};

type Props = {
  /** Parte de la URL en la tienda: …/products/… o …/collections/… */
  kind: keyof typeof KINDS;
  title: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  handle: string;
  /** URL actual guardada (al editar). */
  savedHandle?: string;
  /** Dominio de la tienda para la URL (null = se abrevia con "…"). */
  domain?: string | null;
  /** Imagen que acompaña la vista previa (url relativa a la API). */
  imageUrl?: string | null;
  errors: Record<string, string>;
  disabled?: boolean;
  onChange: (patch: { seoTitle?: string; seoDescription?: string; handle?: string }) => void;
};

/** "Tienda Ñandú" -> "tienda-nandu" (vista previa; la API genera la URL definitiva). */
const slugPreview = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Publicación en motores de búsqueda: vista previa como en Shopify y, al editar, título/descripción/URL. */
export default function SeoSection(props: Props) {
  const { kind, title, description, seoTitle, seoDescription, handle, savedHandle, domain, imageUrl, errors, disabled, onChange } = props;
  const [open, setOpen] = useState(Object.keys(errors).some((k) => k.startsWith('seo') || k === 'handle'));
  const shownTitle = seoTitle || title;
  // La descripción es HTML del editor: en la vista previa va como texto plano.
  const plain = description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const shownDescription = seoDescription || plain.slice(0, 160);
  const shownHandle = handle || savedHandle || slugPreview(title);
  const anyError = !!(errors.seoTitle || errors.seoDescription || errors.handle);

  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, gap: 1 }}>
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
          Publicación en motores de búsqueda
        </Typography>
        {!disabled && !(open || anyError) && (
          <Button size="small" variant="outlined" color="inherit" startIcon={<EditOutlinedIcon />} onClick={() => setOpen(true)} sx={{ flexShrink: 0 }}>
            Editar
          </Button>
        )}
      </Stack>
      {shownTitle ? (
        <Stack direction="row" spacing={2} sx={{ bgcolor: 'action.hover', borderRadius: 3, p: 2, alignItems: 'flex-start' }}>
          {imageUrl && (
            <Avatar variant="rounded" src={mediaSrc(imageUrl)} alt="" sx={{ width: { xs: 64, sm: 96 }, height: { xs: 64, sm: 96 }, borderRadius: 2, flexShrink: 0 }} />
          )}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
              {domain ?? '…'}/{kind}/{shownHandle || '…'}
            </Typography>
            <Typography variant="body1" sx={{ fontWeight: 600, mt: 0.5, overflowWrap: 'anywhere' }}>
              {shownTitle}
            </Typography>
            {shownDescription && (
              <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5, overflowWrap: 'anywhere' }}>
                {shownDescription}
              </Typography>
            )}
          </Box>
        </Stack>
      ) : (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Agrega un título y una descripción para ver cómo aparecerá {KINDS[kind].hint} en los buscadores.
        </Typography>
      )}
      {(open || anyError) && (
        <Stack spacing={2} sx={{ mt: 2 }}>
          <TextField
            label="Título de la página"
            value={seoTitle}
            placeholder={title}
            onChange={(e) => onChange({ seoTitle: e.target.value })}
            error={!!errors.seoTitle}
            helperText={errors.seoTitle ?? `${seoTitle.length} de 70 caracteres`}
            disabled={disabled}
            fullWidth
          />
          <TextField
            label="Meta descripción"
            value={seoDescription}
            onChange={(e) => onChange({ seoDescription: e.target.value })}
            error={!!errors.seoDescription}
            helperText={errors.seoDescription ?? `${seoDescription.length} de 160 caracteres`}
            disabled={disabled}
            multiline
            minRows={2}
            fullWidth
          />
          <TextField
            label={KINDS[kind].url}
            value={handle}
            placeholder={savedHandle || slugPreview(title)}
            onChange={(e) => onChange({ handle: e.target.value })}
            error={!!errors.handle}
            helperText={errors.handle ?? (savedHandle ? 'Cambiarla rompe los enlaces que ya se compartieron' : 'Vacío = se genera desde el título')}
            disabled={disabled}
            fullWidth
            slotProps={{ input: { startAdornment: <InputAdornment position="start">…/{kind}/</InputAdornment> } }}
          />
        </Stack>
      )}
    </Box>
  );
}
