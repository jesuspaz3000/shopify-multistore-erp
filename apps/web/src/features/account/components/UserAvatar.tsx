import Avatar from '@mui/material/Avatar';
import type { SxProps, Theme } from '@mui/material/styles';

type Props = {
  firstName: string;
  lastName: string;
  /** Ruta en la API (`/account/avatar?v=…`); null = iniciales. */
  avatarUrl: string | null;
  size?: number;
  sx?: SxProps<Theme>;
};

export const initialsOf = (firstName: string, lastName: string) => `${firstName.trim()[0] ?? ''}${lastName.trim()[0] ?? ''}`.toUpperCase();

/** La API devuelve rutas relativas a ella; el navegador la alcanza en /api (mismo origen: lleva la sesión). */
export const avatarSrc = (avatarUrl: string | null) => (avatarUrl ? `/api${avatarUrl}` : undefined);

/** Foto de perfil o, sin foto, las iniciales sobre un degradado de la marca. */
export default function UserAvatar({ firstName, lastName, avatarUrl, size = 36, sx }: Props) {
  return (
    <Avatar
      src={avatarSrc(avatarUrl)}
      alt={`${firstName} ${lastName}`}
      sx={[
        {
          width: size,
          height: size,
          fontSize: Math.round(size * 0.4),
          color: '#fff',
          background: 'linear-gradient(135deg, #6366F1 0%, #0D9488 100%)',
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {initialsOf(firstName, lastName)}
    </Avatar>
  );
}
