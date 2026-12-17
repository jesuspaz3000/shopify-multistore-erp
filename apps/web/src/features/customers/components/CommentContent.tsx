'use client';

import { type CommentRef, commentRefText, type CustomerCommentView } from '@erp/contracts';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import TextLink from '@/components/ui/TextLink';
import { formatBytes } from '@/features/products/components/media-format';
import { commentAttachmentUrl } from '../api/customers.api';

type Props = {
  tenant: string;
  customerId: number;
  /** "/{tenant}/{shop}": base de los enlaces a clientes y productos. */
  basePath: string;
  comment: CustomerCommentView;
};

function refHref(basePath: string, r: CommentRef): string | null {
  switch (r.type) {
    case 'customer':
      return `${basePath}/customers/${r.id}`;
    case 'product':
      return `${basePath}/products/${r.id}`;
    case 'variant':
      return r.productId ? `${basePath}/products/${r.productId}` : null;
    case 'user':
      return null;
  }
}

/** Parte el texto en trozos, con cada `@Nombre`/`#Página` como enlace (la más larga gana si se solapan). */
export function splitRefs(body: string, refs: CommentRef[]): (string | CommentRef)[] {
  const marks = refs.map((r) => ({ r, text: commentRefText(r) })).sort((a, b) => b.text.length - a.text.length);
  const out: (string | CommentRef)[] = [];
  let plain = '';
  for (let i = 0; i < body.length; ) {
    const hit = marks.find((m) => body.startsWith(m.text, i));
    if (hit) {
      if (plain) out.push(plain);
      plain = '';
      out.push(hit.r);
      i += hit.text.length;
    } else {
      plain += body[i];
      i++;
    }
  }
  if (plain) out.push(plain);
  return out;
}

export default function CommentContent({ tenant, customerId, basePath, comment }: Props) {
  const parts: ReactNode[] = splitRefs(comment.body, comment.refs).map((p, i) => {
    if (typeof p === 'string') return p;
    const href = refHref(basePath, p);
    const text = commentRefText(p);
    return href ? (
      <TextLink key={i} href={href} sx={{ fontWeight: 600 }}>
        {text}
      </TextLink>
    ) : (
      <Box key={i} component="span" sx={{ color: 'primary.main', fontWeight: 600 }}>
        {text}
      </Box>
    );
  });
  const url = (attachmentId: number) => commentAttachmentUrl(tenant, customerId, comment.id, attachmentId);
  const images = comment.attachments.filter((a) => a.isImage);
  const others = comment.attachments.filter((a) => !a.isImage);

  return (
    <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }}>
      {comment.body && (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {parts}
        </Typography>
      )}
      {images.length > 0 && (
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
          {images.map((a) => (
            <Box
              key={a.id}
              component="a"
              href={url(a.id)}
              target="_blank"
              rel="noopener"
              title={a.name}
              sx={{ display: 'block', width: 96, height: 96, borderRadius: 2, overflow: 'hidden', border: 1, borderColor: 'divider' }}
            >
              {/* Imagen privada de la empresa (por el proxy /api con la sesión). */}
              <Box component="img" src={url(a.id)} alt={a.name} loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            </Box>
          ))}
        </Stack>
      )}
      {others.length > 0 && (
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
          {others.map((a) => (
            <Chip
              key={a.id}
              component="a"
              href={url(a.id)}
              download={a.name}
              clickable
              icon={<InsertDriveFileOutlinedIcon />}
              label={`${a.name} · ${formatBytes(a.size)}`}
              size="small"
              variant="outlined"
              sx={{ maxWidth: 280 }}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}
