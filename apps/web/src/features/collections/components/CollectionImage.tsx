'use client';

import { MEDIA_ACCEPTED_TYPES, MEDIA_MAX_BYTES } from '@erp/contracts';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import CloseIcon from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { mediaSrc, uploadMedia } from '@/features/products/api/media.api';
import { ApiError } from '@/lib/http';

type Image = { id: number; url: string };
type Props = { tenant: string; value: Image | null; onChange: (image: Image | null) => void; onError: (message: string | null) => void; disabled?: boolean };

const SIZE = 112;

/** Imagen de la colección: cuadro para subirla (o arrastrarla); con imagen, clic la cambia y la X la quita. */
export default function CollectionImage({ tenant, value, onChange, onError, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    onError(null);
    if (!(MEDIA_ACCEPTED_TYPES as readonly string[]).includes(file.type)) return onError('Formato no admitido (JPG, PNG, GIF o WebP)');
    if (file.size > MEDIA_MAX_BYTES) return onError('La imagen supera los 20 MB');
    setUploading(true);
    try {
      const { id, url } = await uploadMedia(tenant, file);
      onChange({ id, url });
    } catch (error) {
      onError(error instanceof ApiError ? error.message : 'No se pudo subir la imagen');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Box
      sx={{ position: 'relative', width: SIZE, height: SIZE, flexShrink: 0 }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!disabled && !uploading) void upload(e.dataTransfer.files[0]);
      }}
    >
      <input
        ref={input}
        type="file"
        accept={MEDIA_ACCEPTED_TYPES.join(',')}
        hidden
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = ''; // permite volver a elegir el mismo archivo
        }}
      />
      <ButtonBase
        onClick={() => input.current?.click()}
        disabled={disabled || uploading}
        aria-label={value ? 'Cambiar imagen' : 'Agregar imagen'}
        sx={{
          width: '100%',
          height: '100%',
          flexDirection: 'column',
          gap: 0.5,
          border: value ? 1 : 2,
          borderStyle: value ? 'solid' : 'dashed',
          borderColor: 'divider',
          borderRadius: 2,
          overflow: 'hidden',
          color: 'text.secondary',
          '&:hover': { borderColor: 'text.secondary' },
          '&:focus-visible': { outline: 2, outlineColor: 'primary.main' },
        }}
      >
        {uploading ? (
          <CircularProgress size={24} />
        ) : value ? (
          <Box component="img" src={mediaSrc(value.url)} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        ) : (
          <>
            <AddPhotoAlternateOutlinedIcon />
            <Typography variant="caption">Agregar imagen</Typography>
          </>
        )}
      </ButtonBase>
      {value && !disabled && !uploading && (
        <IconButton
          size="small"
          aria-label="Quitar imagen"
          onClick={() => onChange(null)}
          sx={{ position: 'absolute', top: 4, right: 4, p: 0.25, bgcolor: 'background.paper', border: 1, borderColor: 'divider', '&:hover': { bgcolor: 'background.paper' } }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      )}
    </Box>
  );
}
