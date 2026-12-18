"use client";

import {
  getShopifyqlClause,
  getShopifyqlList,
  getShopifyqlVisualize,
  reportValueLabel,
  SHOPIFYQL_DATASETS,
  SHOPIFYQL_VISUALIZATION_LABELS,
  SHOPIFYQL_VISUALIZATIONS,
  setShopifyqlClauses,
  setShopifyqlVisualize,
  shopifyqlFieldLabel,
  shopifyqlItemName,
  shopifyqlLiteral,
  splitShopifyqlList,
} from "@erp/contracts";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useState } from "react";

const GRANULARITIES = [
  ["hour", "Hora"],
  ["day", "Día"],
  ["week", "Semana"],
  ["month", "Mes"],
  ["quarter", "Trimestre"],
  ["year", "Año"],
] as const;

const OPERATORS = [
  ["=", "es"],
  ["!=", "no es"],
  ["IN", "es uno de"],
  ["NOT IN", "no es uno de"],
  [">", "mayor que"],
  ["<", "menor que"],
  [">=", "mayor o igual que"],
  ["<=", "menor o igual que"],
] as const;
const OPERATOR_LABEL: Record<string, string> = Object.fromEntries(
  OPERATORS.map(([op, label]) => [op, label]),
);

/** "human_or_bot_session = 'human'" → dimensión, operador y valores, para mostrarlo como Shopify. */
function parseCondition(
  cond: string,
): { field: string; op: string; values: string[] } | null {
  const m =
    /^([A-Za-z_][A-Za-z0-9_]*)\s*(NOT\s+IN|IN|!=|<>|>=|<=|=|>|<)\s*([\s\S]+)$/i.exec(
      cond.trim(),
    );
  if (!m) return null;
  const op = m[2]!.toUpperCase().replace(/\s+/g, " ").replace("<>", "!=");
  const raw = m[3]!.trim().replace(/^\(([\s\S]*)\)$/, "$1");
  const values = splitShopifyqlList(raw).map((v) =>
    v.replace(/^'([\s\S]*)'$/, "$1").replace(/\\'/g, "'"),
  );
  return { field: m[1]!, op, values };
}

/** Quita ORDER BY si nombra un campo que ya no está (Shopify daría error). */
function dropOrderBy(query: string, field: string): string | null | undefined {
  const order = getShopifyqlClause(query, "ORDER BY");
  return order &&
    new RegExp(`(^|[^A-Za-z0-9_])${field}([^A-Za-z0-9_]|$)`).test(order)
    ? null
    : undefined;
}

type Props = {
  query: string;
  /** run: cambia los datos (se vuelve a ejecutar); false: solo el gráfico. */
  onChange: (query: string, run: boolean) => void;
  cumulative: boolean;
  onCumulative: (value: boolean) => void;
};

/** Panel "Controles" de Shopify: cambia la consulta sin escribir ShopifyQL. */
export default function ReportControls({
  query,
  onChange,
  cumulative,
  onCumulative,
}: Props) {
  const [menu, setMenu] = useState<{
    kind: "metric" | "dimension";
    anchor: HTMLElement;
  } | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  const dataset =
    (getShopifyqlClause(query, "FROM") ?? "")
      .trim()
      .split(/\s/)[0]
      ?.toLowerCase() ?? "";
  const schema = SHOPIFYQL_DATASETS[dataset];
  const show = getShopifyqlList(query, "SHOW");
  const metrics = show.map((item) => ({ item, name: shopifyqlItemName(item) }));
  const groupBy = getShopifyqlList(query, "GROUP BY");
  const timeseries = getShopifyqlClause(query, "TIMESERIES");
  const viz = getShopifyqlVisualize(query);
  const visualized = viz?.metrics.length
    ? viz.metrics
    : metrics.slice(0, 1).map((m) => m.name);
  const where = getShopifyqlClause(query, "WHERE");
  const conditions = where ? splitShopifyqlList(where, "AND") : [];
  const vizType = viz?.type ?? "";

  const toggleVisualized = (name: string, on: boolean) => {
    const next = metrics
      .map((m) => m.name)
      .filter((n) => (n === name ? on : visualized.includes(n)));
    if (next.length)
      onChange(
        setShopifyqlVisualize(query, {
          metrics: next,
          type: viz?.type ?? null,
        }),
        false,
      );
  };
  const removeMetric = (name: string) => {
    const nextShow = metrics.filter((m) => m.name !== name).map((m) => m.item);
    let q = setShopifyqlClauses(query, {
      SHOW: nextShow.join(", "),
      "ORDER BY": dropOrderBy(query, name),
    });
    if (viz)
      q = setShopifyqlVisualize(q, {
        metrics: viz.metrics.filter((n) => n !== name),
        type: viz.type,
      });
    onChange(q, true);
  };
  const removeDimension = (dim: string | "TIMESERIES") => {
    if (dim === "TIMESERIES")
      return onChange(
        setShopifyqlClauses(query, {
          TIMESERIES: null,
          "ORDER BY": dropOrderBy(query, timeseries ?? ""),
        }),
        true,
      );
    const next = groupBy.filter((d) => d !== dim);
    onChange(
      setShopifyqlClauses(query, {
        "GROUP BY": next.length ? next.join(", ") : null,
        "ORDER BY": dropOrderBy(query, dim),
      }),
      true,
    );
  };
  const removeCondition = (index: number) => {
    const next = conditions.filter((_, i) => i !== index);
    onChange(
      setShopifyqlClauses(query, {
        WHERE: next.length ? next.join(" AND ") : null,
      }),
      true,
    );
  };

  const addable =
    menu?.kind === "metric"
      ? (schema?.metrics ?? []).filter(
          (m) => !metrics.some((x) => x.name === m),
        )
      : (schema?.dimensions ?? []).filter((d) => !groupBy.includes(d));

  return (
    <>
      <Stack spacing={2} divider={<Divider flexItem />} sx={{ p: 2 }}>
        <Section
          title="Métricas"
          addLabel="Agregar métrica"
          onAdd={(anchor) => setMenu({ kind: "metric", anchor })}
          disabled={!schema}
        >
          {metrics.map((m) => (
            <Row
              key={m.name}
              onRemove={
                metrics.length > 1 ? () => removeMetric(m.name) : undefined
              }
              removeLabel={`Quitar ${shopifyqlFieldLabel(m.name)}`}
            >
              <FormControlLabel
                sx={{
                  m: 0,
                  minWidth: 0,
                  "& .MuiFormControlLabel-label": {
                    fontSize: 14,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  },
                }}
                control={
                  <Checkbox
                    size="small"
                    checked={visualized.includes(m.name)}
                    onChange={(e) => toggleVisualized(m.name, e.target.checked)}
                    sx={{ p: 0.5, mr: 0.5 }}
                  />
                }
                label={shopifyqlFieldLabel(m.name)}
              />
            </Row>
          ))}
          {!metrics.length && <Empty>Sin métricas (SHOW)</Empty>}
        </Section>

        <Section
          title="Dimensiones"
          addLabel="Agregar dimensión"
          onAdd={(anchor) => setMenu({ kind: "dimension", anchor })}
          disabled={!schema}
        >
          {timeseries && (
            <Row
              onRemove={() => removeDimension("TIMESERIES")}
              removeLabel="Quitar la serie temporal"
            >
              <TextField
                select
                variant="standard"
                size="small"
                value={
                  GRANULARITIES.some(([g]) => g === timeseries.toLowerCase())
                    ? timeseries.toLowerCase()
                    : ""
                }
                onChange={(e) =>
                  onChange(
                    setShopifyqlClauses(query, {
                      TIMESERIES: e.target.value,
                      "ORDER BY": dropOrderBy(query, timeseries),
                    }),
                    true,
                  )
                }
                slotProps={{
                  htmlInput: { "aria-label": "Agrupar por tiempo" },
                }}
                sx={{ minWidth: 120 }}
              >
                {GRANULARITIES.map(([g, label]) => (
                  <MenuItem key={g} value={g}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
            </Row>
          )}
          {groupBy.map((d) => (
            <Row
              key={d}
              onRemove={() => removeDimension(d)}
              removeLabel={`Quitar ${shopifyqlFieldLabel(d)}`}
            >
              <Typography variant="body2" noWrap>
                {shopifyqlFieldLabel(d)}
              </Typography>
            </Row>
          ))}
          {!timeseries && !groupBy.length && <Empty>Sin dimensiones</Empty>}
        </Section>

        <Section title="Visualización">
          <TextField
            select
            variant="standard"
            size="small"
            value={vizType}
            onChange={(e) =>
              onChange(
                setShopifyqlVisualize(query, {
                  metrics: visualized,
                  type: e.target.value || null,
                }),
                false,
              )
            }
            slotProps={{
              select: { displayEmpty: true },
              htmlInput: { "aria-label": "Tipo de gráfico" },
            }}
            fullWidth
          >
            <MenuItem value="">Automática</MenuItem>
            {SHOPIFYQL_VISUALIZATIONS.map((t) => (
              <MenuItem key={t} value={t}>
                {SHOPIFYQL_VISUALIZATION_LABELS[t]}
              </MenuItem>
            ))}
            {vizType &&
              !(SHOPIFYQL_VISUALIZATIONS as readonly string[]).includes(
                vizType,
              ) && <MenuItem value={vizType}>{vizType}</MenuItem>}
          </TextField>
          {timeseries && (
            <FormControlLabel
              sx={{
                mt: 1,
                mx: 0,
                justifyContent: "space-between",
                "& .MuiFormControlLabel-label": { fontSize: 14 },
              }}
              labelPlacement="start"
              control={
                <Switch
                  size="small"
                  checked={cumulative}
                  onChange={(e) => onCumulative(e.target.checked)}
                />
              }
              label="Acumulado"
            />
          )}
        </Section>

        <Section
          title="Filtros"
          addLabel="Agregar filtro"
          onAdd={() => setFilterOpen(true)}
          disabled={!schema?.dimensions.length}
        >
          {conditions.map((c, i) => {
            const parsed = parseCondition(c);
            return (
              // Las condiciones no tienen id: se usa su posición.
              <Row
                key={i}
                onRemove={() => removeCondition(i)}
                removeLabel="Quitar filtro"
                align="flex-start"
              >
                {parsed ? (
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" noWrap>
                      {shopifyqlFieldLabel(parsed.field)}
                    </Typography>
                    <Stack
                      direction="row"
                      sx={{ flexWrap: "wrap", gap: 0.5, mt: 0.5 }}
                    >
                      <Chip
                        size="small"
                        label={OPERATOR_LABEL[parsed.op] ?? parsed.op}
                      />
                      {parsed.values.map((v) => (
                        <Chip
                          key={v}
                          size="small"
                          variant="outlined"
                          label={reportValueLabel(parsed.field, v)}
                        />
                      ))}
                    </Stack>
                  </Box>
                ) : (
                  <Typography
                    variant="body2"
                    sx={{
                      fontFamily: "monospace",
                      fontSize: 12,
                      wordBreak: "break-word",
                    }}
                  >
                    {c}
                  </Typography>
                )}
              </Row>
            );
          })}
          {!conditions.length && <Empty>Sin filtros</Empty>}
        </Section>
      </Stack>

      <Menu
        anchorEl={menu?.anchor}
        open={!!menu}
        onClose={() => setMenu(null)}
        slotProps={{ paper: { sx: { maxHeight: 360 } } }}
      >
        {menu?.kind === "dimension" && !timeseries && (
          <ListSubheader>Tiempo</ListSubheader>
        )}
        {menu?.kind === "dimension" &&
          !timeseries &&
          GRANULARITIES.map(([g, label]) => (
            <MenuItem
              key={g}
              onClick={() => {
                setMenu(null);
                onChange(setShopifyqlClauses(query, { TIMESERIES: g }), true);
              }}
            >
              {label}
            </MenuItem>
          ))}
        {menu?.kind === "dimension" && !timeseries && addable.length > 0 && (
          <ListSubheader>{schema?.label}</ListSubheader>
        )}
        {addable.map((f) => (
          <MenuItem
            key={f}
            onClick={() => {
              setMenu(null);
              if (menu?.kind === "metric")
                onChange(
                  setShopifyqlClauses(query, { SHOW: [...show, f].join(", ") }),
                  true,
                );
              else
                onChange(
                  setShopifyqlClauses(query, {
                    "GROUP BY": [...groupBy, f].join(", "),
                  }),
                  true,
                );
            }}
          >
            {shopifyqlFieldLabel(f)}
          </MenuItem>
        ))}
        {!addable.length && (menu?.kind === "metric" || timeseries) && (
          <MenuItem disabled>No hay más para agregar</MenuItem>
        )}
      </Menu>

      <FilterDialog
        open={filterOpen}
        dimensions={schema?.dimensions ?? []}
        onClose={() => setFilterOpen(false)}
        onAdd={(cond) => {
          setFilterOpen(false);
          onChange(
            setShopifyqlClauses(query, {
              WHERE: [...conditions, cond].join(" AND "),
            }),
            true,
          );
        }}
      />
    </>
  );
}

function Section({
  title,
  addLabel,
  onAdd,
  disabled,
  children,
}: {
  title: string;
  addLabel?: string;
  onAdd?: (anchor: HTMLElement) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Box component="section" aria-label={title}>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          justifyContent: "space-between",
          mb: 0.5,
          minHeight: 28,
        }}
      >
        <Typography
          variant="caption"
          sx={{ color: "text.secondary", fontWeight: 600 }}
        >
          {title}
        </Typography>
        {onAdd && addLabel && (
          <Tooltip title={addLabel}>
            <span>
              <IconButton
                size="small"
                aria-label={addLabel}
                onClick={(e) => onAdd(e.currentTarget)}
                disabled={disabled}
              >
                <AddIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
      </Stack>
      <Stack spacing={0.5}>{children}</Stack>
    </Box>
  );
}

function Row({
  children,
  onRemove,
  removeLabel,
  align = "center",
}: {
  children: React.ReactNode;
  onRemove?: () => void;
  removeLabel: string;
  align?: "center" | "flex-start";
}) {
  return (
    <Stack
      direction="row"
      spacing={0.5}
      sx={{
        alignItems: align,
        justifyContent: "space-between",
        minHeight: 32,
        "&:hover .remove, & .remove:focus-visible": { opacity: 1 },
      }}
    >
      <Box sx={{ minWidth: 0, flex: 1 }}>{children}</Box>
      {onRemove && (
        <Tooltip title={removeLabel}>
          <IconButton
            className="remove"
            size="small"
            aria-label={removeLabel}
            onClick={onRemove}
            sx={{ opacity: { xs: 1, md: 0.4 } }}
          >
            <CloseIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <Typography variant="body2" sx={{ color: "text.disabled" }}>
    {children}
  </Typography>
);

function FilterDialog({
  open,
  dimensions,
  onClose,
  onAdd,
}: {
  open: boolean;
  dimensions: string[];
  onClose: () => void;
  onAdd: (condition: string) => void;
}) {
  const [field, setField] = useState("");
  const [op, setOp] = useState<string>("=");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setField(dimensions[0] ?? "");
      setOp("=");
      setValue("");
      setError(null);
    }
  }

  const submit = () => {
    const list = op === "IN" || op === "NOT IN";
    const values = (list ? value.split(",") : [value])
      .map((v) => v.trim())
      .filter(Boolean);
    if (!field) return setError("Elige una dimensión");
    if (!values.length) return setError("Escribe un valor");
    const literals = values.map(shopifyqlLiteral);
    onAdd(
      list
        ? `${field} ${op} (${literals.join(", ")})`
        : `${field} ${op} ${literals[0]}`,
    );
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <Box
        component="form"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          submit();
        }}
      >
        <DialogTitle>Agregar filtro</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              select
              label="Dimensión"
              value={field}
              onChange={(e) => setField(e.target.value)}
              fullWidth
            >
              {dimensions.map((d) => (
                <MenuItem key={d} value={d}>
                  {shopifyqlFieldLabel(d)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Condición"
              value={op}
              onChange={(e) => setOp(e.target.value)}
              fullWidth
            >
              {OPERATORS.map(([o, label]) => (
                <MenuItem key={o} value={o}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Valor"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              error={!!error}
              helperText={
                error ??
                (op === "IN" || op === "NOT IN"
                  ? "Separa los valores con comas"
                  : "Como lo guarda Shopify (ej. desktop, Peru)")
              }
              fullWidth
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="contained">
            Agregar
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
