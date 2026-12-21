/**
 * Demo seed for a Monrovia clothing shop. Generated once per browser and kept
 * in localStorage; "Reset demo" regenerates it.
 *
 * History is produced by replaying real operations (opening stock, purchases,
 * sales, returns, expenses, cash-ups) through the same functions the app uses,
 * so every figure is consistent with the stock ledger and money accounts.
 * All names, prices and balances are sample data.
 */
import type {
  BusinessSettings,
  Category,
  Currency,
  FinancialAccount,
  ID,
  Minor,
  Product,
  ProductVariation,
  Role,
  StoreData,
  User,
} from "@/lib/types";
import { convert } from "@/lib/domain/money";
import { computeTotals, unitPriceFor, type TenderInput } from "@/lib/domain/sale";
import { stockLevels } from "@/lib/domain/stock";
import { expectedByChannel } from "@/lib/domain/cashup";
import { addDays, startOfDay } from "@/lib/domain/time";
import * as ops from "./ops";
import type { Ctx } from "./ops";

/** Bump when the shape of StoreData or the seed changes; stored data is then reseeded. */
export const SCHEMA_VERSION = 4;

const HISTORY_DAYS = 45;
/** Unit costs in the table are ex-works; landed cost in Monrovia is about 30% higher. */
const COST_FACTOR = 1.3;

/* ───────── deterministic randomness ───────── */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  private next: () => number;
  constructor(seed: number) {
    this.next = mulberry32(seed);
  }
  float() {
    return this.next();
  }
  int(min: number, max: number) {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  chance(p: number) {
    return this.next() < p;
  }
  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
  weighted<T>(items: readonly T[], weight: (t: T) => number): T | undefined {
    const total = items.reduce((a, t) => a + Math.max(0, weight(t)), 0);
    if (total <= 0) return undefined;
    let r = this.next() * total;
    for (const t of items) {
      r -= Math.max(0, weight(t));
      if (r < 0) return t;
    }
    return items[items.length - 1];
  }
  uuid() {
    const hex = Array.from({ length: 32 }, () => Math.floor(this.next() * 16).toString(16));
    hex[12] = "4";
    hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
    const h = hex.join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
}

/* ───────── catalogue definition ───────── */

const HEX: Record<string, string> = {
  Blue: "#3B6FD4",
  "Light Blue": "#9CC3F0",
  White: "#FFFFFF",
  Black: "#000000",
  Navy: "#1F2A55",
  Red: "#C0392B",
  Grey: "#8C8C8C",
  Beige: "#D8C3A0",
  Pink: "#F2A7C0",
  "Orange Print": "#E07A1F",
  "Green Print": "#2E8B57",
  Yellow: "#E8B820",
  Khaki: "#B9A77A",
  Olive: "#6B6B2A",
  Charcoal: "#3A3A3A",
  Brown: "#7A4A26",
  Nude: "#D9B49A",
  Burgundy: "#7A1F2B",
};

interface ProductDef {
  name: string;
  sku: string;
  category: string;
  brand?: string;
  description: string;
  sizes: string[];
  colours: string[];
  usd: number; // whole dollars
  lrd: number; // whole LRD
  costCents: number;
  reorder: number;
  /** Relative popularity. */
  pop: number;
  /** Opening stock range per variation. */
  open: [number, number];
}

const PRODUCTS: ProductDef[] = [
  {
    name: "Slim-fit Oxford Shirt",
    sku: "SH-OXF",
    category: "Shirts",
    description: "Cotton Oxford weave, button-down collar.",
    sizes: ["S", "M", "L", "XL", "XXL"],
    colours: ["Blue", "White", "Black"],
    usd: 25,
    lrd: 4600,
    costCents: 1100,
    reorder: 2,
    pop: 9,
    open: [7, 13],
  },
  {
    name: "Short-sleeve Linen Shirt",
    sku: "SH-LIN",
    category: "Shirts",
    description: "Light linen blend for the heat.",
    sizes: ["M", "L", "XL"],
    colours: ["White", "Beige"],
    usd: 22,
    lrd: 4100,
    costCents: 950,
    reorder: 2,
    pop: 5,
    open: [7, 12],
  },
  {
    name: "Classic Dress Shirt",
    sku: "SH-DRS",
    category: "Shirts",
    description: "Long-sleeve office shirt, easy iron.",
    sizes: ["S", "M", "L", "XL"],
    colours: ["White", "Light Blue", "Pink"],
    usd: 28,
    lrd: 5200,
    costCents: 1250,
    reorder: 2,
    pop: 6,
    open: [6, 12],
  },
  {
    name: "Ankara Print Shirt",
    sku: "SH-ANK",
    category: "Shirts",
    description: "Wax-print cotton, short sleeve.",
    sizes: ["M", "L", "XL"],
    colours: ["Orange Print", "Green Print"],
    usd: 30,
    lrd: 5500,
    costCents: 1300,
    reorder: 2,
    pop: 5,
    open: [6, 11],
  },
  {
    name: "Classic Polo T-shirt",
    sku: "TS-POL",
    category: "T-shirts",
    description: "Piqué cotton polo.",
    sizes: ["S", "M", "L"],
    colours: ["White", "Navy", "Red"],
    usd: 15,
    lrd: 2800,
    costCents: 650,
    reorder: 3,
    pop: 8,
    open: [9, 16],
  },
  {
    name: "Crew-neck Cotton Tee",
    sku: "TS-CRW",
    category: "T-shirts",
    description: "Heavyweight cotton crew neck.",
    sizes: ["S", "M", "L", "XL"],
    colours: ["Black", "White", "Grey"],
    usd: 10,
    lrd: 1850,
    costCents: 400,
    reorder: 3,
    pop: 9,
    open: [11, 20],
  },
  {
    name: "V-neck Tee",
    sku: "TS-VNK",
    category: "T-shirts",
    description: "Soft jersey V-neck.",
    sizes: ["M", "L", "XL"],
    colours: ["Black", "White"],
    usd: 10,
    lrd: 1850,
    costCents: 400,
    reorder: 3,
    pop: 5,
    open: [9, 16],
  },
  {
    name: "Graphic Print Tee",
    sku: "TS-GRF",
    category: "T-shirts",
    description: "Screen-printed front graphic.",
    sizes: ["M", "L", "XL"],
    colours: ["Black", "Yellow"],
    usd: 12,
    lrd: 2200,
    costCents: 500,
    reorder: 3,
    pop: 5,
    open: [8, 14],
  },
  {
    name: "Straight-leg Jeans",
    sku: "JN-STR",
    category: "Jeans",
    description: "Mid-rise denim, straight leg.",
    sizes: ["30", "32", "34", "36"],
    colours: ["Black", "Blue"],
    usd: 30,
    lrd: 5500,
    costCents: 1350,
    reorder: 2,
    pop: 8,
    open: [7, 13],
  },
  {
    name: "Slim-fit Stretch Jeans",
    sku: "JN-SLM",
    category: "Jeans",
    description: "Stretch denim, slim through the leg.",
    sizes: ["30", "32", "34"],
    colours: ["Blue", "Grey"],
    usd: 32,
    lrd: 5900,
    costCents: 1400,
    reorder: 2,
    pop: 6,
    open: [7, 12],
  },
  {
    name: "Ripped Skinny Jeans",
    sku: "JN-RIP",
    category: "Jeans",
    description: "Distressed skinny fit.",
    sizes: ["28", "30", "32"],
    colours: ["Light Blue"],
    usd: 28,
    lrd: 5200,
    costCents: 1200,
    reorder: 2,
    pop: 4,
    open: [6, 11],
  },
  {
    name: "Women's High-waist Jeans",
    sku: "JN-HWW",
    category: "Jeans",
    description: "High rise, tapered leg.",
    sizes: ["26", "28", "30", "32"],
    colours: ["Blue", "Black"],
    usd: 30,
    lrd: 5500,
    costCents: 1300,
    reorder: 2,
    pop: 6,
    open: [6, 12],
  },
  {
    name: "Chino Trousers",
    sku: "TR-CHI",
    category: "Trousers",
    description: "Cotton twill chinos.",
    sizes: ["30", "32", "34", "36"],
    colours: ["Khaki", "Navy", "Olive"],
    usd: 28,
    lrd: 5200,
    costCents: 1200,
    reorder: 2,
    pop: 7,
    open: [6, 12],
  },
  {
    name: "Formal Suit Trousers",
    sku: "TR-FRM",
    category: "Trousers",
    description: "Flat-front suiting trousers.",
    sizes: ["30", "32", "34", "36"],
    colours: ["Black", "Charcoal"],
    usd: 35,
    lrd: 6500,
    costCents: 1550,
    reorder: 2,
    pop: 5,
    open: [6, 11],
  },
  {
    name: "Cargo Trousers",
    sku: "TR-CRG",
    category: "Trousers",
    description: "Six-pocket utility trousers.",
    sizes: ["30", "32", "34"],
    colours: ["Olive", "Black"],
    usd: 26,
    lrd: 4800,
    costCents: 1100,
    reorder: 2,
    pop: 4,
    open: [6, 11],
  },
  {
    name: "Joggers",
    sku: "TR-JOG",
    category: "Trousers",
    description: "Fleece-back joggers, cuffed.",
    sizes: ["M", "L", "XL"],
    colours: ["Black", "Grey"],
    usd: 18,
    lrd: 3350,
    costCents: 750,
    reorder: 3,
    pop: 6,
    open: [8, 14],
  },
  {
    name: "Leather Oxford Shoes",
    sku: "SO-OXF",
    category: "Shoes",
    description: "Lace-up leather dress shoes.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Black", "Brown"],
    usd: 60,
    lrd: 11100,
    costCents: 2800,
    reorder: 1,
    pop: 4,
    open: [5, 9],
  },
  {
    name: "Leather Loafers",
    sku: "SO-LOF",
    category: "Shoes",
    description: "Slip-on penny loafers.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Brown", "Black"],
    usd: 48,
    lrd: 8900,
    costCents: 2200,
    reorder: 1,
    pop: 4,
    open: [5, 9],
  },
  {
    name: "Women's Block Heels",
    sku: "SO-HEL",
    category: "Shoes",
    description: "Mid-height block heel pumps.",
    sizes: ["EU 37", "EU 38", "EU 39", "EU 40"],
    colours: ["Black", "Nude"],
    usd: 40,
    lrd: 7400,
    costCents: 1800,
    reorder: 1,
    pop: 4,
    open: [5, 9],
  },
  {
    name: "Leather Sandals",
    sku: "SO-SDL",
    category: "Shoes",
    description: "Open-toe leather sandals.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43"],
    colours: ["Brown"],
    usd: 25,
    lrd: 4600,
    costCents: 1100,
    reorder: 1,
    pop: 4,
    open: [5, 10],
  },
  {
    name: "Leather Sneakers",
    sku: "SN-LEA",
    category: "Sneakers",
    description: "Clean white-sole leather sneakers.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["White", "Black"],
    usd: 55,
    lrd: 10200,
    costCents: 2500,
    reorder: 1,
    pop: 6,
    open: [5, 9],
  },
  {
    name: "Canvas Low-tops",
    sku: "SN-CNV",
    category: "Sneakers",
    description: "Vulcanised canvas low-tops.",
    sizes: ["EU 39", "EU 40", "EU 41", "EU 42", "EU 43"],
    colours: ["White", "Black", "Navy"],
    usd: 30,
    lrd: 5500,
    costCents: 1300,
    reorder: 1,
    pop: 5,
    open: [5, 9],
  },
  {
    name: "Running Trainers",
    sku: "SN-RUN",
    category: "Sneakers",
    description: "Lightweight mesh trainers.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Grey", "Blue"],
    usd: 45,
    lrd: 8300,
    costCents: 2000,
    reorder: 1,
    pop: 4,
    open: [5, 9],
  },
  {
    name: "High-top Sneakers",
    sku: "SN-HTP",
    category: "Sneakers",
    description: "Padded-collar high-tops.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Red", "Black"],
    usd: 50,
    lrd: 9250,
    costCents: 2300,
    reorder: 1,
    pop: 4,
    open: [5, 8],
  },
  {
    name: "Comfort Slides",
    sku: "SL-SLD",
    category: "Slippers",
    description: "Cushioned pool slides.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Black"],
    usd: 12,
    lrd: 2200,
    costCents: 500,
    reorder: 2,
    pop: 6,
    open: [0, 0],
  },
  {
    name: "Flip-flops",
    sku: "SL-FLP",
    category: "Slippers",
    description: "Rubber flip-flops.",
    sizes: ["EU 39", "EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Black", "Blue"],
    usd: 6,
    lrd: 1100,
    costCents: 220,
    reorder: 3,
    pop: 6,
    open: [8, 14],
  },
  {
    name: "Leather House Slippers",
    sku: "SL-LTH",
    category: "Slippers",
    description: "Closed-back leather slippers.",
    sizes: ["EU 40", "EU 41", "EU 42", "EU 43", "EU 44"],
    colours: ["Brown"],
    usd: 20,
    lrd: 3700,
    costCents: 850,
    reorder: 1,
    pop: 3,
    open: [5, 9],
  },
  {
    name: "Leather Belt",
    sku: "AC-BLT",
    category: "Accessories",
    description: "Full-grain leather, pin buckle.",
    sizes: ["32", "34", "36", "38"],
    colours: ["Black", "Brown"],
    usd: 15,
    lrd: 2800,
    costCents: 600,
    reorder: 2,
    pop: 5,
    open: [7, 12],
  },
  {
    name: "Baseball Cap",
    sku: "AC-CAP",
    category: "Accessories",
    description: "Six-panel cotton cap.",
    sizes: ["One size"],
    colours: ["Black", "White", "Navy"],
    usd: 10,
    lrd: 1850,
    costCents: 350,
    reorder: 3,
    pop: 5,
    open: [9, 16],
  },
  {
    name: "Crew Socks 3-pack",
    sku: "AC-SOK",
    category: "Accessories",
    description: "Cotton-rich crew socks.",
    sizes: ["One size"],
    colours: ["Black", "White"],
    usd: 6,
    lrd: 1100,
    costCents: 220,
    reorder: 4,
    pop: 6,
    open: [13, 22],
  },
  {
    name: "Silk Tie",
    sku: "AC-TIE",
    category: "Accessories",
    description: "Woven silk tie.",
    sizes: ["One size"],
    colours: ["Navy", "Burgundy", "Black"],
    usd: 12,
    lrd: 2200,
    costCents: 450,
    reorder: 2,
    pop: 3,
    open: [6, 11],
  },
  {
    name: "Canvas Tote Bag",
    sku: "AC-TOT",
    category: "Accessories",
    description: "Heavy canvas tote.",
    sizes: ["One size"],
    colours: ["Beige", "Black"],
    usd: 14,
    lrd: 2600,
    costCents: 550,
    reorder: 2,
    pop: 3,
    open: [6, 11],
  },
];

const CATEGORIES = [
  "Shirts",
  "T-shirts",
  "Jeans",
  "Trousers",
  "Shoes",
  "Sneakers",
  "Slippers",
  "Accessories",
];

const USERS: { name: string; username: string; role: Role }[] = [
  { name: "Bendu K.", username: "bendu", role: "owner" },
  { name: "Grace M.", username: "grace", role: "manager" },
  { name: "Musu K.", username: "musu", role: "cashier" },
  { name: "James T.", username: "james", role: "storekeeper" },
];

const SUPPLIERS = [
  {
    name: "Waterside Textile Wholesale",
    contactName: "Abu Kamara",
    phone: "0770 000 101",
    opening: 0,
  },
  {
    name: "Red Light Market Traders",
    contactName: "Comfort Weah",
    phone: "0886 000 202",
    opening: 25000,
  },
  {
    name: "Guangzhou Apparel Export Co.",
    contactName: "Lily Chen",
    phone: "+86 000 0000 303",
    opening: 0,
  },
  {
    name: "Accra Footwear Supply",
    contactName: "Kwame Mensah",
    phone: "+233 00 000 0404",
    opening: 0,
  },
  {
    name: "Broad Street Accessories",
    contactName: "Fatu Sesay",
    phone: "0777 000 505",
    opening: 0,
  },
];

const CUSTOMERS = [
  { name: "Mary Doe", phone: "0770 000 611", limit: 30000, opening: 4600 },
  { name: "Josephine Kollie", phone: "0886 000 612", limit: 25000, opening: 0 },
  { name: "Emmanuel Kpadeh", phone: "0777 000 613", limit: 20000, opening: 7500 },
  { name: "Fatu Kamara", phone: "0880 000 614", limit: 15000, opening: 0 },
  { name: "Patrick Gbessay", phone: "0776 000 615", limit: 0, opening: 0 },
  { name: "Comfort Tarr", phone: "0887 000 616", limit: 20000, opening: 2800 },
  { name: "Samuel Flomo", phone: "0778 000 617", limit: 10000, opening: 0 },
];

const ACCOUNTS: {
  name: string;
  kind: FinancialAccount["kind"];
  currency: Currency;
  opening: Minor;
}[] = [
  { name: "Cash drawer · USD", kind: "cash_usd", currency: "USD", opening: 60000 },
  { name: "Cash drawer · LRD", kind: "cash_lrd", currency: "LRD", opening: 40000 },
  { name: "Orange Money", kind: "orange_money", currency: "LRD", opening: 55000 },
  { name: "MTN Mobile Money", kind: "mtn_momo", currency: "LRD", opening: 20000 },
  { name: "Card terminal", kind: "card", currency: "USD", opening: 0 },
  { name: "Bank account · USD", kind: "bank", currency: "USD", opening: 450000 },
];

export const DEMO_PIN = "1234";

export function defaultSettings(): BusinessSettings {
  return {
    name: "BK's Perfect Fit Collections",
    slogan: "Look Good. Feel Good. Be Perfect.",
    address: "Mechlin Street, around Aminata Gas Station, Liberia",
    phones: ["0770764365", "0881131915"],
    logoPath: "/bk-logo.jpg",
    receiptFooter: "Thank you for shopping with us!",
    returnPolicy: "[RETURN POLICY]",
    timezone: "Africa/Monrovia",
    till: "Till 1",
    currentRate: 18250,
    allowOversell: false,
    discountLimitPct: { owner: 100, manager: 20, cashier: 5, storekeeper: 0 },
  };
}

/* ───────── generator ───────── */

export function createSeed(now: Date, seed = 20261221): StoreData {
  const rng = new Rng(seed);
  const id = () => rng.uuid();
  const today = startOfDay(now);
  const start = addDays(today, -HISTORY_DAYS);
  const at = (day: number, hh: number, mm: number) =>
    new Date(addDays(start, day).getTime() + (hh * 60 + mm) * 60_000);
  const iso = (t: Date) => t.toISOString();
  const startIso = iso(at(0, 7, 0));

  const d: StoreData = {
    schemaVersion: SCHEMA_VERSION,
    seededAt: now.toISOString(),
    users: [],
    categories: [],
    products: [],
    variations: [],
    movements: [],
    suppliers: [],
    purchases: [],
    supplierPayments: [],
    customers: [],
    customerEntries: [],
    sales: [],
    returns: [],
    expenses: [],
    accounts: [],
    accountEntries: [],
    shifts: [],
    exchangeRates: [],
    audit: [],
    settings: defaultSettings(),
    counters: { receipts: {}, returns: 0, adjustments: 0 },
  };
  const stamped = () => ({ id: id(), createdAt: startIso, updatedAt: startIso });

  for (const u of USERS)
    d.users.push({ ...stamped(), ...u, pin: DEMO_PIN, active: true } satisfies User);
  const user = (role: Role) => d.users.find((u) => u.role === role)!;
  const owner = user("owner");
  const manager = user("manager");
  const cashier = user("cashier");
  const storekeeper = user("storekeeper");
  const ctxAt = (actor: User, t: Date): Ctx => ({ actor, now: iso(t), id });

  const catId = new Map<string, ID>();
  for (const name of CATEGORIES) {
    const c: Category = { ...stamped(), name };
    d.categories.push(c);
    catId.set(name, c.id);
  }

  d.exchangeRates.push({ id: id(), effectiveAt: startIso, usdToLrd: 18250, setBy: owner.id });

  for (const a of ACCOUNTS) {
    const acc: FinancialAccount = {
      ...stamped(),
      name: a.name,
      kind: a.kind,
      currency: a.currency,
    };
    d.accounts.push(acc);
    d.accountEntries.push({
      id: id(),
      accountId: acc.id,
      type: "opening",
      amount: a.opening,
      reference: "Opening balance",
      userId: owner.id,
      timestamp: startIso,
    });
  }
  const acc = (kind: FinancialAccount["kind"]) => d.accounts.find((a) => a.kind === kind)!;

  for (const s of SUPPLIERS) {
    d.suppliers.push({
      ...stamped(),
      name: s.name,
      contactName: s.contactName,
      phone: s.phone,
      openingBalanceUsd: s.opening,
    });
  }
  for (const c of CUSTOMERS) {
    const cust = { ...stamped(), name: c.name, phone: c.phone, creditLimitLrd: c.limit };
    d.customers.push(cust);
    if (c.opening) {
      d.customerEntries.push({
        id: id(),
        customerId: cust.id,
        type: "opening",
        amountLrd: c.opening,
        reference: "Opening balance",
        userId: owner.id,
        timestamp: startIso,
      });
    }
  }

  // Products, variations and opening stock.
  const popularity = new Map<ID, number>();
  for (const def of PRODUCTS) {
    const p: Product = {
      ...stamped(),
      name: def.name,
      sku: def.sku,
      categoryId: catId.get(def.category)!,
      description: def.description,
      reorderLevel: def.reorder,
      active: true,
    };
    d.products.push(p);
    for (const colour of def.colours) {
      for (const size of def.sizes) {
        const sizeCode = size.replace("EU ", "").replace("One size", "OS");
        const sku = `${def.sku}-${colour
          .replace(/[^A-Za-z]/g, "")
          .slice(0, 3)
          .toUpperCase()}-${sizeCode}`;
        const v: ProductVariation = {
          ...stamped(),
          productId: p.id,
          size,
          colour,
          colourHex: HEX[colour] ?? "#888888",
          sku,
          barcode: `62${String(d.variations.length + 1).padStart(10, "0")}`,
          priceUsd: def.usd * 100,
          priceLrd: def.lrd,
          avgCostUsd: Math.round(def.costCents * COST_FACTOR),
          active: true,
        };
        d.variations.push(v);
        // Middle sizes sell more.
        const mid = Math.abs(def.sizes.indexOf(size) - (def.sizes.length - 1) / 2);
        popularity.set(v.id, def.pop * (1.6 - mid * 0.25));
        const qty = rng.int(def.open[0], def.open[1]);
        if (qty > 0) {
          d.movements.push({
            id: id(),
            variationId: v.id,
            type: "opening",
            quantity: qty,
            reference: "Opening stock",
            previousQty: 0,
            resultingQty: qty,
            reason: "Opening balance",
            userId: storekeeper.id,
            timestamp: startIso,
          });
        }
      }
    }
  }
  ops.audit(
    d,
    ctxAt(owner, at(0, 7, 0)),
    "demo.seeded",
    "store",
    "Opening stock, accounts and balances loaded",
  );

  const productOf = new Map(
    d.variations.map((v) => [v.id, d.products.find((p) => p.id === v.productId)!]),
  );
  const varBySku = (sku: string) => d.variations.find((v) => v.sku === sku)!;
  const supplierByName = (n: string) => d.suppliers.find((s) => s.name.startsWith(n))!;

  /* ── scheduled events by day ── */

  const rateChanges: Record<number, number> = { 18: 18400, 39: 18500 };

  // Purchases: create on day c, receive on day r (fully or partly). Open ones stay un-received.
  type PlannedPurchase = {
    create: number;
    receive?: number;
    partial?: boolean;
    supplier: string;
    ref: string;
    landed: Minor;
    skus: string[];
    qty: [number, number];
    /** [day, % of the amount owed for this purchase] */ pay?: [number, number];
  };
  const purchases: PlannedPurchase[] = [
    {
      create: 9,
      receive: 12,
      supplier: "Waterside",
      ref: "WTW-2211",
      landed: 4500,
      skus: [
        "TS-CRW-BLA-M",
        "TS-CRW-BLA-L",
        "TS-CRW-WHI-M",
        "TS-CRW-WHI-L",
        "TS-POL-WHI-M",
        "TS-POL-NAV-L",
        "SH-OXF-BLU-M",
        "SH-OXF-WHI-M",
      ],
      qty: [6, 10],
      pay: [12, 100],
    },
    {
      create: 16,
      receive: 21,
      supplier: "Accra",
      ref: "AFS-0937",
      landed: 12000,
      skus: [
        "SN-LEA-WHI-41",
        "SN-LEA-WHI-42",
        "SN-LEA-BLA-42",
        "SN-CNV-WHI-41",
        "SN-CNV-WHI-42",
        "SO-OXF-BLA-42",
        "SO-LOF-BRO-42",
      ],
      qty: [3, 5],
      pay: [21, 60],
    },
    {
      create: 24,
      receive: 27,
      supplier: "Guangzhou",
      ref: "GZA-55120",
      landed: 18000,
      skus: [
        "JN-STR-BLU-32",
        "JN-STR-BLU-34",
        "JN-SLM-BLU-32",
        "JN-HWW-BLU-28",
        "TR-CHI-KHA-32",
        "TR-CHI-NAV-34",
        "TR-JOG-BLA-L",
        "SH-DRS-WHI-L",
      ],
      qty: [4, 8],
      pay: [27, 50],
    },
    {
      create: 33,
      receive: 35,
      supplier: "Broad Street",
      ref: "BSA-118",
      landed: 0,
      skus: ["AC-SOK-BLA-OS", "AC-SOK-WHI-OS", "AC-CAP-BLA-OS", "AC-BLT-BLA-34", "AC-BLT-BRO-36"],
      qty: [5, 10],
      pay: [35, 100],
    },
    {
      create: 38,
      receive: 41,
      partial: true,
      supplier: "Red Light",
      ref: "RLM-4471",
      landed: 3000,
      skus: ["SH-ANK-ORA-L", "SH-ANK-GRE-L", "SH-LIN-WHI-L", "TS-GRF-BLA-L", "TR-CRG-OLI-32"],
      qty: [4, 6],
    },
    {
      create: 43,
      supplier: "Accra",
      ref: "AFS-1002",
      landed: 9000,
      skus: ["SL-SLD-BLA-41", "SL-SLD-BLA-42", "SL-SLD-BLA-43", "SN-HTP-RED-42", "SN-RUN-GRE-42"],
      qty: [4, 6],
    },
    {
      create: HISTORY_DAYS - 1,
      supplier: "Waterside",
      ref: "WTW-2290",
      landed: 3500,
      skus: ["SH-OXF-BLU-L", "SH-OXF-BLU-XL", "JN-STR-BLA-32", "TS-VNK-BLA-M"],
      qty: [5, 8],
    },
  ];
  const purchaseIds = new Map<string, ID>();

  const expensesPlan: {
    day: number;
    category: Parameters<typeof ops.recordExpense>[2]["category"];
    description: string;
    amount: Minor;
    kind: FinancialAccount["kind"];
  }[] = [];
  for (let day = 1; day <= HISTORY_DAYS; day++) {
    const date = at(day, 12, 0);
    const dom = Number(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Monrovia", day: "numeric" }).format(
        date,
      ),
    );
    if (dom === 1) {
      expensesPlan.push({
        day,
        category: "Rent",
        description: "Shop rent — Mechlin Street",
        amount: 45000,
        kind: "bank",
      });
      expensesPlan.push({
        day,
        category: "Water",
        description: "Water delivery (monthly)",
        amount: 1500,
        kind: "cash_lrd",
      });
      expensesPlan.push({
        day,
        category: "Internet",
        description: "Mobile data bundle for the till",
        amount: 3500,
        kind: "orange_money",
      });
    }
    if (dom === 25) {
      expensesPlan.push({
        day,
        category: "Salaries",
        description: "Staff salaries — cashier and storekeeper",
        amount: 36000,
        kind: "bank",
      });
    }
    if (day % 7 === 3)
      expensesPlan.push({
        day,
        category: "Electricity",
        description: "Generator fuel",
        amount: rng.int(9, 14) * 500,
        kind: "cash_lrd",
      });
    if (day % 7 === 5)
      expensesPlan.push({
        day,
        category: "Transport",
        description: "Keke to Waterside market and back",
        amount: rng.int(3, 6) * 250,
        kind: "cash_lrd",
      });
    if (day % 14 === 6)
      expensesPlan.push({
        day,
        category: "Packaging",
        description: "Branded carrier bags",
        amount: 3500,
        kind: "cash_lrd",
      });
  }
  expensesPlan.push({
    day: 22,
    category: "Shipping",
    description: "Freight & clearing — Accra footwear",
    amount: 9500,
    kind: "bank",
  });
  expensesPlan.push({
    day: 30,
    category: "Repairs",
    description: "Fix fitting-room door and lock",
    amount: 4000,
    kind: "cash_lrd",
  });
  expensesPlan.push({
    day: 36,
    category: "Other",
    description: "Shop cleaning supplies",
    amount: 1800,
    kind: "cash_lrd",
  });

  const customersWithCredit = d.customers.filter((c) => c.creditLimitLrd > 0);

  /* ── day-by-day simulation ── */

  for (let day = 1; day <= HISTORY_DAYS; day++) {
    const isToday = day === HISTORY_DAYS;
    const dayDate = addDays(start, day);
    const dow = (new Date(dayDate.getTime()).getUTCDay() + 6) % 7; // Mon=0 … Sun=6
    const sunday = dow === 6;

    // Each day is a list of timed events, run in time order so the ledger reads chronologically.
    const events: { t: Date; run: () => void }[] = [];
    const on = (t: Date, run: () => void) => events.push({ t, run });

    if (rateChanges[day])
      on(at(day, 7, 30), () =>
        ops.setExchangeRate(d, ctxAt(owner, at(day, 7, 30)), rateChanges[day]),
      );

    for (const e of expensesPlan.filter((x) => x.day === day)) {
      const t = at(day, 7, 40);
      on(t, () =>
        ops.recordExpense(d, ctxAt(e.kind === "bank" ? owner : manager, t), {
          date: iso(t),
          category: e.category,
          description: e.description,
          amount: e.amount,
          accountId: acc(e.kind).id,
        }),
      );
    }

    // Weekly card settlement to the bank: a transfer, never income.
    if (dow === 0) {
      on(at(day, 7, 50), () => {
        const cardBal = ops.accountBalance(d, acc("card").id);
        if (cardBal > 0) {
          ops.transferBetweenAccounts(d, ctxAt(owner, at(day, 7, 50)), {
            fromId: acc("card").id,
            toId: acc("bank").id,
            amount: cardBal,
            reference: "Card terminal settlement",
          });
        }
      });
    }
    if (day === 20) {
      on(at(day, 7, 55), () =>
        ops.recordOwnerCapital(d, ctxAt(owner, at(day, 7, 55)), {
          accountId: acc("bank").id,
          amount: 150000,
          reference: "Owner capital for December stock",
        }),
      );
    }

    for (const p of purchases) {
      if (p.create === day) {
        on(at(day, 9, 15), () => {
          const pid = ops.createPurchase(d, ctxAt(manager, at(day, 9, 15)), {
            supplierId: supplierByName(p.supplier).id,
            invoiceRef: p.ref,
            date: iso(at(day, 9, 15)),
            landedCostUsd: p.landed,
            items: p.skus.map((sku) => {
              const v = varBySku(sku);
              const def = PRODUCTS.find((x) => x.sku === productOf.get(v.id)!.sku)!;
              const cost = Math.round(
                def.costCents * COST_FACTOR * (1 + (rng.float() - 0.4) * 0.12),
              );
              return {
                variationId: v.id,
                qtyOrdered: rng.int(p.qty[0], p.qty[1]),
                unitCostUsd: cost,
              };
            }),
          }).id;
          purchaseIds.set(p.ref, pid);
        });
      }
      if (p.receive === day) {
        on(at(day, 10, 5), () => {
          const purchase = d.purchases.find((x) => x.id === purchaseIds.get(p.ref))!;
          ops.receivePurchase(
            d,
            ctxAt(storekeeper, at(day, 10, 5)),
            purchase.id,
            purchase.items.map((i, idx) => ({
              itemId: i.id,
              qty: p.partial
                ? idx < 3
                  ? i.qtyOrdered
                  : idx === 3
                    ? Math.floor(i.qtyOrdered / 2)
                    : 0
                : i.qtyOrdered,
            })),
          );
        });
      }
      if (p.pay && p.pay[0] === day) {
        const pct = p.pay[1];
        on(at(day, 16, 0), () => {
          const purchase = d.purchases.find((x) => x.id === purchaseIds.get(p.ref))!;
          // Paid in full, or a part payment in whole dollars.
          const payable = ops.purchasePayableUsd(purchase);
          const amount = pct === 100 ? payable : Math.floor((payable * pct) / 100 / 100) * 100;
          ops.paySupplier(d, ctxAt(owner, at(day, 16, 0)), {
            supplierId: supplierByName(p.supplier).id,
            purchaseId: purchase.id,
            amountUsd: amount,
            accountId: acc("bank").id,
            reference: `Bank transfer ${p.ref}`,
          });
        });
      }
    }

    // Who sells today: the cashier most days; manager and owner help on busy days.
    const sellers: User[] = [];
    if (!(dow === 2 && day % 2 === 0)) sellers.push(cashier); // cashier's day off every other Wednesday
    if (sellers.length === 0 || dow === 4 || dow === 5 || rng.chance(0.25)) sellers.push(manager);
    if (dow === 5 && rng.chance(0.5)) sellers.push(owner);

    const shifts: { seller: User; shift: StoreData["shifts"][number] }[] = [];
    sellers.forEach((seller, i) => {
      const t = at(day, 8, 2 + i * 7);
      on(t, () =>
        shifts.push({
          seller,
          shift: ops.openShift(d, ctxAt(seller, t), { usd: 2000, lrd: 5000 }),
        }),
      );
    });

    const base = sunday ? rng.int(2, 5) : dow === 5 ? rng.int(9, 15) : rng.int(5, 11);
    const growth = 1 + (day / HISTORY_DAYS) * 0.25;
    const count = Math.round(base * growth);
    for (let i = 0; i < count; i++) {
      const minutes = rng.int(8 * 60 + 25, 19 * 60 + 10);
      const t = at(day, Math.floor(minutes / 60), minutes % 60);
      const pickHelper = rng.float();
      on(t, () => {
        if (shifts.length === 0) return;
        const { seller } =
          shifts.length > 1 && pickHelper < 0.35
            ? shifts[1 + Math.floor(rng.float() * (shifts.length - 1))]
            : shifts[0];
        seedSale(d, rng, ctxAt(seller, t), popularity, customersWithCredit);
      });
    }

    // A few stock adjustments and returns along the way.
    if (day === 14)
      on(at(day, 18, 0), () =>
        ops.adjustStock(d, ctxAt(storekeeper, at(day, 18, 0)), {
          variationId: varBySku("TS-CRW-WHI-L").id,
          quantity: -1,
          type: "adjustment",
          reason: "Damaged — stained in display window",
        }),
      );
    if (day === 29)
      on(at(day, 18, 10), () =>
        ops.adjustStock(d, ctxAt(manager, at(day, 18, 10)), {
          variationId: varBySku("AC-CAP-NAV-OS").id,
          quantity: 1,
          type: "correction",
          reason: "Found in back store during count",
        }),
      );
    if (day === 31)
      on(at(day, 18, 20), () =>
        ops.adjustStock(d, ctxAt(storekeeper, at(day, 18, 20)), {
          variationId: varBySku("SL-FLP-BLU-42").id,
          quantity: -1,
          type: "adjustment",
          reason: "Missing — not found at stock count",
        }),
      );
    if (day === 33 || day === 37 || day === HISTORY_DAYS - 1) {
      let returnId: ID | undefined;
      on(at(day, 11, 20), () => (returnId = seedReturn(d, rng, day, at, ctxAt, manager)));
      // The latest return is left awaiting inspection so the approval step can be demonstrated.
      if (day !== HISTORY_DAYS - 1) {
        on(at(day, 15, 0), () => {
          const r = d.returns.find((x) => x.id === returnId);
          if (!r) return;
          const damaged = r.reason.startsWith("Seam");
          ops.decideReturn(d, ctxAt(owner, at(day, 15, 0)), r.id, {
            approve: true,
            condition: damaged ? "damaged" : "sellable",
            note: damaged
              ? "Seam split at hem — set aside for supplier claim."
              : "Inspected: unworn, tags attached.",
          });
        });
      }
    }

    // Close shifts at the end of past days. Today's shifts stay open.
    if (!isToday) {
      on(at(day, 19, 30), () => {
        for (const { seller, shift } of shifts) {
          const expected = expectedByChannel(shift, d.accounts, d.accountEntries);
          const short = day === HISTORY_DAYS - 3 && seller.id === cashier.id;
          ops.closeShift(d, ctxAt(seller, at(day, 19, 30)), shift.id, {
            counted: { ...expected, cash_lrd: expected.cash_lrd - (short ? 500 : 0) },
            note: short
              ? "Gave L$500 too much change; customer promised to bring it back."
              : undefined,
          });
        }
      });
    }

    // Today, only what has already happened (sales stop five minutes before now).
    const cutoff = isToday ? now.getTime() - 5 * 60_000 : Infinity;
    events
      .filter((e) => e.t.getTime() <= cutoff)
      .sort((a, b) => a.t.getTime() - b.t.getTime())
      .forEach((e) => e.run());
  }

  // Keep the newest rate as the default for new sales.
  d.settings.currentRate = d.exchangeRates[d.exchangeRates.length - 1].usdToLrd;
  return d;
}

function roundUp(amount: Minor, step: Minor) {
  return Math.ceil(amount / step) * step;
}

function seedSale(
  d: StoreData,
  rng: Rng,
  ctx: Ctx,
  popularity: Map<ID, number>,
  creditCustomers: StoreData["customers"],
) {
  const levels = stockLevels(d.movements);
  const lineCount = rng.chance(0.55) ? 1 : rng.chance(0.7) ? 2 : 3;
  const lines: { variationId: ID; qty: number }[] = [];
  for (let i = 0; i < lineCount; i++) {
    const v = rng.weighted(d.variations, (x) =>
      lines.some((l) => l.variationId === x.id)
        ? 0
        : ((popularity.get(x.id) ?? 1) * Math.min(levels.get(x.id) ?? 0, 6)) / 6,
    );
    if (!v) break;
    const qty = (levels.get(v.id) ?? 0) >= 2 && rng.chance(0.15) ? 2 : 1;
    lines.push({ variationId: v.id, qty });
  }
  if (lines.length === 0) return;

  const currency: Currency = rng.chance(0.52) ? "USD" : "LRD";
  const rate = d.settings.currentRate;
  const vmap = new Map(d.variations.map((v) => [v.id, v]));
  const subtotal = computeTotals(lines, (id) => unitPriceFor(vmap.get(id)!, currency), 0).subtotal;
  const limit = d.settings.discountLimitPct[ctx.actor.role];
  let discount = 0;
  if (rng.chance(0.18)) {
    // A small goodwill discount within the seller's limit, rounded down to $1 / L$50.
    const raw = Math.floor((subtotal * Math.min(limit, 5)) / 100);
    discount = raw - (raw % (currency === "USD" ? 100 : 50));
  }
  const total = subtotal - discount;

  let customerId: ID | undefined;
  const payments: TenderInput[] = [];
  const roll = rng.float();
  const ref = (prefix: string) => `${prefix}-${rng.int(10000, 99999)}`;

  if (roll < 0.06 && creditCustomers.length) {
    const c = rng.pick(creditCustomers);
    const owed = ops.customerBalance(d, c.id);
    const creditLrd = convert(total, currency, "LRD", rate);
    if (owed + creditLrd <= c.creditLimitLrd) {
      customerId = c.id;
      payments.push({ method: "credit", amount: total });
    }
  }
  if (payments.length === 0) {
    if (rng.chance(0.12)) customerId = rng.pick(d.customers).id;
    if (currency === "USD") {
      if (roll < 0.62)
        payments.push({ method: "cash_usd", amount: roundUp(total, rng.chance(0.5) ? 500 : 1000) });
      else if (roll < 0.8) payments.push({ method: "card", amount: total, reference: ref("CRD") });
      else {
        // Mixed cash: some LRD notes, the rest in USD.
        const lrd = rng.pick([1000, 2000, 3000]);
        const lrdInUsd = convert(lrd, "LRD", "USD", rate);
        if (lrdInUsd < total) {
          payments.push({ method: "cash_lrd", amount: lrd });
          payments.push({ method: "cash_usd", amount: roundUp(total - lrdInUsd, 100) });
        } else payments.push({ method: "cash_usd", amount: roundUp(total, 500) });
      }
    } else {
      if (roll < 0.5)
        payments.push({ method: "cash_lrd", amount: roundUp(total, rng.chance(0.6) ? 500 : 1000) });
      else if (roll < 0.7)
        payments.push({ method: "orange_money", amount: total, reference: ref("OM") });
      else if (roll < 0.85)
        payments.push({ method: "mtn_momo", amount: total, reference: ref("MM") });
      else {
        // Dollars first, Orange Money for the rest.
        const usd = rng.pick([2000, 4000, 6000]);
        const usdInLrd = convert(usd, "USD", "LRD", rate);
        if (usdInLrd < total) {
          payments.push({ method: "cash_usd", amount: usd });
          payments.push({ method: "orange_money", amount: total - usdInLrd, reference: ref("OM") });
        } else payments.push({ method: "cash_lrd", amount: roundUp(total, 500) });
      }
    }
  }

  ops.recordSale(d, ctx, {
    requestId: ctx.id(),
    saleCurrency: currency,
    lines,
    discount,
    customerId,
    payments,
  });
}

function seedReturn(
  d: StoreData,
  rng: Rng,
  day: number,
  at: (day: number, hh: number, mm: number) => Date,
  ctxAt: (actor: User, t: Date) => Ctx,
  manager: User,
): ID | undefined {
  const dayStart = at(day - 3, 0, 0).toISOString();
  const dayEnd = at(day - 1, 23, 59).toISOString();
  const candidates = d.sales.filter(
    (s) => s.timestamp >= dayStart && s.timestamp <= dayEnd && s.items.some((i) => i.qty >= 1),
  );
  if (candidates.length === 0) return;
  const sale = rng.pick(candidates);
  const item = sale.items[0];
  const outcome = sale.customerId ? (rng.chance(0.5) ? "store_credit" : "exchange") : "refund";
  const r = ops.createReturn(d, ctxAt(manager, at(day, 11, 20)), {
    saleId: sale.id,
    items: [{ saleItemId: item.id, qty: 1 }],
    reason: rng.pick([
      "Wrong size — too small",
      "Customer changed mind, tags on",
      "Seam coming apart",
    ]),
    outcome,
    refundMethod:
      outcome === "refund" ? (sale.saleCurrency === "USD" ? "cash_usd" : "cash_lrd") : undefined,
  });
  return r.id;
}
