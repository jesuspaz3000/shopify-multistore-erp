'use client';

import { DISCOUNT_TYPE_LABELS, DISCOUNT_TYPES } from '@erp/contracts';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Link from 'next/link';
import { DiscountTypeIcon } from '../discount-labels';

type Props = { open: boolean; onClose: () => void; /** /{tenant}/{shop}/marketing/discounts/new */ newPath: string };

/** "Seleccionar tipo de descuento" (como en Shopify): los 4 tipos, cada uno abre su formulario. */
export default function DiscountTypeDialog({ open, onClose, newPath }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="discount-type-title">
      <DialogTitle id="discount-type-title" sx={{ pr: 7 }}>
        Seleccionar tipo de descuento
        <IconButton aria-label="Cerrar" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <List disablePadding>
        {DISCOUNT_TYPES.map((type) => (
          <ListItemButton key={type} component={Link} href={`${newPath}?type=${type}`} divider onClick={onClose} sx={{ py: 1.5 }}>
            <ListItemIcon sx={{ minWidth: 36, alignSelf: 'flex-start', mt: 0.5, color: 'text.primary' }}>
              <DiscountTypeIcon type={type} />
            </ListItemIcon>
            <ListItemText primary={DISCOUNT_TYPE_LABELS[type].label} secondary={DISCOUNT_TYPE_LABELS[type].help} />
            <ChevronRightIcon sx={{ color: 'text.secondary' }} />
          </ListItemButton>
        ))}
      </List>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancelar
        </Button>
      </DialogActions>
    </Dialog>
  );
}
