import "server-only";
import { getOrders } from "@/features/admin/data/orders";
import { LOW_STOCK_THRESHOLD, getAdminProducts, type AdminProduct } from "@/features/admin/data/products";

/**
 * Stock per product and size, with 7-day sales from the orders so the owner
 * can see what will run out first. Adds, edits, and removals go through
 * `inventoryStore`, which keeps a session ledger on top of the sample stock.
 */

export type InventoryItem = Pick<AdminProduct, "id" | "name" | "sku" | "image" | "categoryId" | "categoryName" | "sizes" | "stock" | "totalStock" | "pricePaise"> & {
  sold7d: Record<string, number>;
  sold7dTotal: number;
  /** Days until the busiest size sells out at the current pace; null when nothing sold. */
  coverDays: number | null;
  lowSizes: number;
  outSizes: number;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function getInventory(now = new Date()): InventoryItem[] {
  const since = now.getTime() - WEEK_MS;
  const sold = new Map<string, number>();
  for (const order of getOrders(now)) {
    if (order.status === "cancelled" || new Date(order.placedAt).getTime() < since) continue;
    for (const item of order.items) sold.set(`${item.productId}:${item.size}`, (sold.get(`${item.productId}:${item.size}`) ?? 0) + item.quantity);
  }

  return getAdminProducts().map((product) => {
    const stock = overlaidStock(product);
    const totalStock = Object.values(stock).reduce((total, units) => total + units, 0);
    const sold7d = Object.fromEntries(product.sizes.map((size) => [size, sold.get(`${product.id}:${size}`) ?? 0]));
    const covers = product.sizes
      .filter((size) => sold7d[size] > 0)
      .map((size) => (stock[size] ?? 0) / (sold7d[size] / 7));
    const levels = product.sizes.map((size) => stock[size] ?? 0);
    return {
      id: product.id,
      name: product.name,
      sku: product.sku,
      image: product.image,
      categoryId: product.categoryId,
      categoryName: product.categoryName,
      sizes: product.sizes,
      stock,
      totalStock,
      pricePaise: product.pricePaise,
      sold7d,
      sold7dTotal: Object.values(sold7d).reduce((total, units) => total + units, 0),
      coverDays: covers.length ? Math.floor(Math.min(...covers)) : null,
      lowSizes: levels.filter((left) => left > 0 && left <= LOW_STOCK_THRESHOLD).length,
      outSizes: levels.filter((left) => left === 0).length,
    };
  });
}

export function getInventoryStats(now = new Date()) {
  const items = getInventory(now);
  return {
    units: items.reduce((total, item) => total + item.totalStock, 0),
    valuePaise: items.reduce((total, item) => total + item.totalStock * item.pricePaise, 0),
    lowSizes: items.reduce((total, item) => total + item.lowSizes, 0),
    outSizes: items.reduce((total, item) => total + item.outSizes, 0),
    sold7d: items.reduce((total, item) => total + item.sold7dTotal, 0),
  };
}

// Listing query --------------------------------------------------------------

export const INVENTORY_VIEWS = ["all", "restock", "out", "healthy"] as const;
export type InventoryView = (typeof INVENTORY_VIEWS)[number];

export const INVENTORY_SORTS = ["attention", "cover", "sold", "stock-asc", "name"] as const;
export type InventorySort = (typeof INVENTORY_SORTS)[number];

export type InventoryQuery = { q: string; category: string; view: InventoryView; sort: InventorySort; page: number };

export const INVENTORY_PAGE_SIZE = 20;

const VIEW_FILTER: Record<InventoryView, (item: InventoryItem) => boolean> = {
  all: () => true,
  restock: (item) => item.lowSizes + item.outSizes > 0,
  out: (item) => item.outSizes > 0,
  healthy: (item) => item.lowSizes + item.outSizes === 0,
};

const cover = (item: InventoryItem) => item.coverDays ?? Number.POSITIVE_INFINITY;

const SORTERS: Record<InventorySort, (a: InventoryItem, b: InventoryItem) => number> = {
  attention: (a, b) => b.outSizes - a.outSizes || b.lowSizes - a.lowSizes || cover(a) - cover(b) || a.name.localeCompare(b.name),
  cover: (a, b) => cover(a) - cover(b) || a.totalStock - b.totalStock,
  sold: (a, b) => b.sold7dTotal - a.sold7dTotal || a.name.localeCompare(b.name),
  "stock-asc": (a, b) => a.totalStock - b.totalStock,
  name: (a, b) => a.name.localeCompare(b.name),
};

function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export function parseInventoryQuery(params: Record<string, string | string[] | undefined>): InventoryQuery {
  const view = first(params.view) as InventoryView;
  const sort = first(params.sort) as InventorySort;
  const page = Number.parseInt(first(params.page), 10);
  return {
    q: first(params.q).trim().slice(0, 80),
    category: first(params.category).slice(0, 40),
    view: INVENTORY_VIEWS.includes(view) ? view : "all",
    sort: INVENTORY_SORTS.includes(sort) ? sort : "attention",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

export function filterInventory(query: Omit<InventoryQuery, "page">, now = new Date()) {
  const needle = query.q.toLowerCase();
  const scoped = getInventory(now).filter(
    (item) => (!query.category || item.categoryId === query.category) && (!needle || [item.name, item.sku].some((field) => field.toLowerCase().includes(needle))),
  );
  const counts = Object.fromEntries(INVENTORY_VIEWS.map((view) => [view, scoped.filter(VIEW_FILTER[view]).length])) as Record<InventoryView, number>;
  return { items: scoped.filter(VIEW_FILTER[query.view]).sort(SORTERS[query.sort]), counts };
}

export function queryInventory(query: InventoryQuery, now = new Date()) {
  const { items, counts } = filterInventory(query, now);
  const pageCount = Math.max(1, Math.ceil(items.length / INVENTORY_PAGE_SIZE));
  const page = Math.min(query.page, pageCount);
  return { items: items.slice((page - 1) * INVENTORY_PAGE_SIZE, page * INVENTORY_PAGE_SIZE), total: items.length, page, pageCount, counts };
}

// History --------------------------------------------------------------------

export type InventoryKind = "received" | "adjusted" | "removed" | "sold";

export type InventoryHistoryEntry = {
  id: string;
  at: string;
  productId: string;
  productName: string;
  sku: string;
  size: string;
  kind: InventoryKind;
  /** Signed change. Positive stock comes in, negative stock goes out. */
  delta: number;
  before: number | null;
  after: number | null;
  note: string;
  by: string;
  /** Sales are derived from orders, so they can't be deleted. */
  canDelete: boolean;
  href: string;
};

const HISTORY_MS = 14 * 24 * 60 * 60 * 1000;

export function getInventoryHistory(now = new Date()): InventoryHistoryEntry[] {
  const products = new Map(getAdminProducts().map((product) => [product.id, product]));
  const manual: InventoryHistoryEntry[] = ledger().movements.map((move) => {
    const product = products.get(move.productId);
    return {
      id: move.id,
      at: move.at,
      productId: move.productId,
      productName: product?.name ?? "Unknown product",
      sku: product?.sku ?? "",
      size: move.size,
      kind: move.kind,
      delta: move.delta,
      before: move.before,
      after: move.after,
      note: move.note,
      by: move.by,
      canDelete: true,
      href: `/admin/products/${move.productId}`,
    };
  });

  const since = now.getTime() - HISTORY_MS;
  const sales: InventoryHistoryEntry[] = [];
  for (const order of getOrders(now)) {
    if (order.status === "cancelled" || order.payment.status === "refunded") continue;
    if (new Date(order.placedAt).getTime() < since) continue;
    order.items.forEach((item, index) => {
      sales.push({
        id: `sale:${order.id}:${index}`,
        at: order.placedAt,
        productId: item.productId,
        productName: item.name,
        sku: item.sku,
        size: item.size,
        kind: "sold",
        delta: -item.quantity,
        before: null,
        after: null,
        note: `Order ${order.number}`,
        by: order.customer.name,
        canDelete: false,
        href: `/admin/orders?q=${encodeURIComponent(order.number)}`,
      });
    });
  }

  return [...manual, ...sales].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}

// Writes ---------------------------------------------------------------------

export type StockChange = { productId: string; size: string; stock: number };

type MovementKind = Exclude<InventoryKind, "sold">;

type Movement = {
  id: string;
  at: string;
  productId: string;
  size: string;
  kind: MovementKind;
  delta: number;
  before: number;
  after: number;
  note: string;
  by: string;
};

type Ledger = { movements: Movement[]; stock: Record<string, number> };

const ledgerGlobal = globalThis as typeof globalThis & { __hbInventoryLedger?: Ledger };

/** Survives hot reload so a stock change stays visible until the server restarts. */
function ledger(): Ledger {
  if (!ledgerGlobal.__hbInventoryLedger) ledgerGlobal.__hbInventoryLedger = { movements: [], stock: {} };
  return ledgerGlobal.__hbInventoryLedger;
}

function stockKey(productId: string, size: string) {
  return `${productId}:${size}`;
}

function baseStock(productId: string, size: string) {
  const product = getAdminProducts().find((item) => item.id === productId);
  return product?.stock[size] ?? 0;
}

function currentStock(productId: string, size: string) {
  return ledger().stock[stockKey(productId, size)] ?? baseStock(productId, size);
}

function overlaidStock(product: AdminProduct) {
  const overrides = ledger().stock;
  return Object.fromEntries(
    product.sizes.map((size) => {
      const override = overrides[stockKey(product.id, size)];
      return [size, override ?? product.stock[size] ?? 0];
    }),
  );
}

function movementId() {
  return `mov_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Rebuild one size from the sample count plus the movements still on the ledger. */
function replay(productId: string, size: string) {
  const book = ledger();
  let stock = baseStock(productId, size);
  const moves = book.movements
    .filter((move) => move.productId === productId && move.size === size)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  for (const move of moves) {
    const before = stock;
    const after = Math.max(0, Math.min(99_999, before + move.delta));
    move.before = before;
    move.after = after;
    move.delta = after - before;
    stock = after;
  }
  const key = stockKey(productId, size);
  if (moves.length === 0) delete book.stock[key];
  else book.stock[key] = stock;
}

function record(input: { productId: string; size: string; delta: number; kind: MovementKind; note: string; by: string }) {
  const before = currentStock(input.productId, input.size);
  const after = Math.max(0, Math.min(99_999, before + input.delta));
  const delta = after - before;
  if (delta === 0) return null;
  const move: Movement = {
    id: movementId(),
    at: new Date().toISOString(),
    productId: input.productId,
    size: input.size,
    kind: input.kind,
    delta,
    before,
    after,
    note: input.note,
    by: input.by,
  };
  ledger().movements.push(move);
  ledger().stock[stockKey(input.productId, input.size)] = after;
  return move;
}

/**
 * The single place stock writes go through. Changes sit on a session ledger
 * layered over the sample catalogue until a database replaces this body.
 */
export const inventoryStore = {
  async setStock(changes: StockChange[], by: string): Promise<{ persisted: boolean }> {
    for (const change of changes) {
      const before = currentStock(change.productId, change.size);
      const delta = change.stock - before;
      if (delta === 0) continue;
      record({
        productId: change.productId,
        size: change.size,
        delta,
        kind: change.stock === 0 ? "removed" : "adjusted",
        note: change.stock === 0 ? "Stock removed" : "Count edited in the list",
        by,
      });
    }
    return { persisted: true };
  },

  async receive(input: { productId: string; size: string; quantity: number; note: string; by: string }): Promise<{ persisted: boolean }> {
    record({
      productId: input.productId,
      size: input.size,
      delta: input.quantity,
      kind: "received",
      note: input.note || "Stock received",
      by: input.by,
    });
    return { persisted: true };
  },

  async removeMovement(id: string): Promise<{ ok: boolean }> {
    const book = ledger();
    const index = book.movements.findIndex((move) => move.id === id);
    if (index < 0) return { ok: false };
    const removed = book.movements[index];
    if (!removed) return { ok: false };
    const { productId, size } = removed;
    book.movements.splice(index, 1);
    replay(productId, size);
    return { ok: true };
  },
};
