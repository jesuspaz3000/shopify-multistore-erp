'use client';

import {
  COMMENT_ATTACHMENT_ACCEPT,
  COMMENT_ATTACHMENT_MAX_BYTES,
  type CommentRef,
  type CommentRefOption,
  type CommentRefType,
  commentRefText,
  MAX_COMMENT_ATTACHMENTS,
  MAX_CUSTOMER_COMMENT,
} from '@erp/contracts';
import AlternateEmailIcon from '@mui/icons-material/AlternateEmail';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import SellOutlinedIcon from '@mui/icons-material/SellOutlined';
import SentimentSatisfiedAltOutlinedIcon from '@mui/icons-material/SentimentSatisfiedAltOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import TagIcon from '@mui/icons-material/Tag';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import InputBase from '@mui/material/InputBase';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { type ReactNode, useRef, useState } from 'react';
import { formatBytes } from '@/features/products/components/media-format';
import EmojiPicker from './EmojiPicker';
import RefPicker from './RefPicker';

export type NewComment = { body: string; refs: CommentRef[]; files: File[] };

type Props = {
  tenant: string;
  customerId: number;
  /** Iniciales de quien escribe (avatar). */
  initials: string;
  /** Puede referenciar productos y variantes (#). */
  canCatalog: boolean;
  posting: boolean;
  /** true = publicado (se limpia el cuadro). */
  onPost: (comment: NewComment) => Promise<boolean>;
};

type RefKind = Exclude<CommentRefType, 'user'>;
type Panel = 'emoji' | 'user' | 'refs' | RefKind;

const REF_KINDS: { type: RefKind; label: string; icon: ReactNode; catalog: boolean }[] = [
  { type: 'customer', label: 'Clientes', icon: <PersonOutlinedIcon fontSize="small" />, catalog: false },
  { type: 'product', label: 'Productos', icon: <SellOutlinedIcon fontSize="small" />, catalog: true },
  { type: 'variant', label: 'Variantes', icon: <StyleOutlinedIcon fontSize="small" />, catalog: true },
];

/** "Deja un comentario..." encima de la cronología, como en Shopify: emojis, @menciones, #referencias y adjuntos. */
export default function CommentBox({ tenant, customerId, initials, canCatalog, posting, onPost }: Props) {
  const [body, setBody] = useState('');
  const [refs, setRefs] = useState<CommentRef[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const buttons = useRef<Partial<Record<'emoji' | 'user' | 'refs', HTMLButtonElement | null>>>({});
  /** Dónde insertar al elegir: posición del cursor y, si se escribió "@" o "#", ese carácter se reemplaza. */
  const caret = useRef<{ start: number; end: number }>({ start: 0, end: 0 });

  const kinds = REF_KINDS.filter((k) => canCatalog || !k.catalog);
  const empty = body.trim() === '' && files.length === 0;

  const open = (p: Panel, typed = false) => {
    const el = input.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    caret.current = typed ? { start: start - 1, end: start } : { start, end };
    setAnchor(buttons.current[p === 'emoji' || p === 'user' ? p : 'refs'] ?? null);
    setPanel(p);
  };

  const insert = (text: string) => {
    const { start, end } = caret.current;
    const before = body.slice(0, start);
    // Una mención pegada a una palabra no se reconoce: se separa con un espacio.
    const pad = before && !/\s$/.test(before) && /^[@#]/.test(text) ? ' ' : '';
    const next = `${before}${pad}${text}${body.slice(end)}`.slice(0, MAX_CUSTOMER_COMMENT);
    const cursor = start + pad.length + text.length;
    setBody(next);
    setPanel(null);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(cursor, cursor);
    });
  };

  const pickRef = (type: CommentRefType, o: CommentRefOption) => {
    const ref: CommentRef = { type, id: o.id, label: o.label, ...(o.productId ? { productId: o.productId } : {}) };
    setRefs((rs) => (rs.some((r) => r.type === type && r.id === o.id) ? rs : [...rs, ref]));
    insert(`${commentRefText(ref)} `);
  };

  const addFiles = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const tooBig = picked.find((f) => f.size > COMMENT_ATTACHMENT_MAX_BYTES);
    if (tooBig) setFileError(`"${tooBig.name}" supera los 20 MB`);
    else if (files.length + picked.length > MAX_COMMENT_ATTACHMENTS) setFileError(`Máximo ${MAX_COMMENT_ATTACHMENTS} archivos por comentario`);
    else {
      setFileError(null);
      setFiles((fs) => [...fs, ...picked]);
    }
    if (fileInput.current) fileInput.current.value = '';
  };

  const post = async () => {
    if (empty || posting) return;
    const text = body.trim();
    const used = refs.filter((r) => text.includes(commentRefText(r)));
    if (await onPost({ body: text, refs: used, files })) {
      setBody('');
      setRefs([]);
      setFiles([]);
      setFileError(null);
    }
  };

  const kind = kinds.find((k) => k.type === panel);

  const tool = (key: 'emoji' | 'user' | 'refs', label: string, icon: ReactNode) => (
    <Tooltip title={label}>
      <span>
        <IconButton
          size="small"
          aria-label={label}
          disabled={posting}
          ref={(el: HTMLButtonElement | null) => {
            buttons.current[key] = el;
          }}
          onClick={() => open(key)}
          color={panel === key || (key === 'refs' && kind) ? 'primary' : 'default'}
        >
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );

  return (
    <Box>
      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
        <Stack direction="row" spacing={1.5} sx={{ p: 1.5, alignItems: 'flex-start' }}>
          <Avatar sx={{ width: 36, height: 36, fontSize: 14, bgcolor: 'primary.main' }}>{initials}</Avatar>
          <InputBase
            inputRef={input}
            value={body}
            onChange={(e) => {
              const next = e.target.value;
              const at = e.target.selectionStart ?? next.length;
              const typed = next.length === body.length + 1 ? next[at - 1] : '';
              setBody(next);
              // "@" o "#" al empezar una palabra abre el buscador (como en Shopify).
              if ((typed === '@' || typed === '#') && (at === 1 || /\s/.test(next[at - 2]))) open(typed === '@' ? 'user' : 'refs', true);
            }}
            onKeyDown={(e) => {
              // Ctrl/Cmd + Enter publica (Enter solo hace salto de línea).
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void post();
            }}
            placeholder="Deja un comentario..."
            multiline
            minRows={1}
            maxRows={8}
            fullWidth
            disabled={posting}
            sx={{ py: 0.75 }}
            inputProps={{ 'aria-label': 'Comentario', maxLength: MAX_CUSTOMER_COMMENT }}
          />
        </Stack>
        {(files.length > 0 || fileError) && (
          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, px: 1.5, pb: 1.5 }}>
            {files.map((f, i) => (
              <Chip
                key={`${f.name}-${i}`}
                icon={<InsertDriveFileOutlinedIcon />}
                label={`${f.name} · ${formatBytes(f.size)}`}
                onDelete={posting ? undefined : () => setFiles((fs) => fs.filter((_, j) => j !== i))}
                size="small"
                sx={{ maxWidth: 280 }}
              />
            ))}
            {fileError && (
              <Typography variant="caption" role="alert" sx={{ color: 'error.main', alignSelf: 'center' }}>
                {fileError}
              </Typography>
            )}
          </Stack>
        )}
        <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.75, bgcolor: 'action.hover' }}>
          {tool('emoji', 'Agregar emoji', <SentimentSatisfiedAltOutlinedIcon fontSize="small" />)}
          {tool('user', 'Mencionar a un empleado', <AlternateEmailIcon fontSize="small" />)}
          {tool('refs', 'Hacer referencia a una página', <TagIcon fontSize="small" />)}
          <Tooltip title="Adjuntar archivo">
            <span>
              <IconButton size="small" aria-label="Adjuntar archivo" disabled={posting || files.length >= MAX_COMMENT_ATTACHMENTS} onClick={() => fileInput.current?.click()}>
                <AttachFileIcon fontSize="small" sx={{ transform: 'rotate(45deg)' }} />
              </IconButton>
            </span>
          </Tooltip>
          <input ref={fileInput} type="file" hidden multiple accept={COMMENT_ATTACHMENT_ACCEPT} aria-label="Archivos adjuntos" onChange={(e) => addFiles(e.target.files)} />
          <Box sx={{ flex: 1 }} />
          <Button variant="contained" size="small" disabled={empty} loading={posting} onClick={() => void post()}>
            Publicar
          </Button>
        </Stack>
      </Paper>
      <Typography variant="caption" component="p" sx={{ color: 'text.secondary', textAlign: 'right', mt: 0.75 }}>
        Solo tú y otros empleados pueden ver los comentarios
      </Typography>

      <Popover
        open={Boolean(panel && anchor)}
        anchorEl={anchor}
        onClose={() => setPanel(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { borderRadius: 3, mt: 0.5 } } }}
      >
        {panel === 'emoji' && <EmojiPicker onPick={insert} />}
        {panel === 'user' && <RefPicker tenant={tenant} customerId={customerId} type="user" onPick={(o) => pickRef('user', o)} />}
        {panel === 'refs' && (
          <List sx={{ width: 280, py: 1 }} aria-label="Hacer referencia a">
            {kinds.map((k) => (
              <ListItemButton key={k.type} onClick={() => setPanel(k.type)} autoFocus={k === kinds[0]}>
                <ListItemIcon sx={{ minWidth: 36 }}>{k.icon}</ListItemIcon>
                <ListItemText primary={k.label} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
                <ChevronRightIcon fontSize="small" sx={{ color: 'text.secondary' }} />
              </ListItemButton>
            ))}
          </List>
        )}
        {kind && (
          <Box>
            <Stack direction="row" sx={{ alignItems: 'center', px: 1, pt: 1 }}>
              <IconButton size="small" aria-label="Volver" onClick={() => setPanel('refs')}>
                <ArrowBackIcon fontSize="small" />
              </IconButton>
              <Typography variant="subtitle2">{kind.label}</Typography>
            </Stack>
            <RefPicker tenant={tenant} customerId={customerId} type={kind.type} icon={kind.icon} onPick={(o) => pickRef(kind.type, o)} />
          </Box>
        )}
      </Popover>
    </Box>
  );
}
