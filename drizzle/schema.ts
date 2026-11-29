import {
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

const userRoleEnum = pgEnum("user_role", ["admin", "manager", "staff"]);
const accountStatusEnum = pgEnum("account_status", ["pending", "active", "disabled"]);
const productConditionEnum = pgEnum("product_condition", ["New", "Used", "Refurbished"]);
const invoiceStatusEnum = pgEnum("invoice_status", ["Pending", "Paid"]);

/** Core user table backing local password and OAuth authentication. */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }).unique(),
  passwordHash: varchar("passwordHash", { length: 255 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: userRoleEnum("role").default("staff").notNull(),
  accountStatus: accountStatusEnum("accountStatus").default("active").notNull(),
  sessionVersion: integer("sessionVersion").default(0).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true, mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  lastSignedIn: timestamp("lastSignedIn", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 180 }).notNull(),
  sku: varchar("sku", { length: 80 }).notNull().unique(),
  category: varchar("category", { length: 80 }).notNull(),
  supplier: varchar("supplier", { length: 180 }),
  price: integer("price").notNull(),
  cost: integer("cost").notNull(),
  stock: integer("stock").notNull().default(0),
  reorderPoint: integer("reorderPoint").notNull().default(5),
  condition: productConditionEnum("condition").notNull().default("New"),
  createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true, mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const sales = pgTable("sales", {
  id: serial("id").primaryKey(),
  invoiceNumber: varchar("invoiceNumber", { length: 40 }).notNull().unique(),
  customerName: varchar("customerName", { length: 180 }).notNull(),
  subtotal: integer("subtotal").notNull(),
  discount: integer("discount").notNull().default(0),
  tax: integer("tax").notNull().default(0),
  total: integer("total").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export const invoices = pgTable("invoices", {
  id: serial("id").primaryKey(),
  invoiceNumber: varchar("invoiceNumber", { length: 40 }).notNull().unique(),
  customerName: varchar("customerName", { length: 180 }).notNull(),
  total: integer("total").notNull(),
  status: invoiceStatusEnum("status").notNull().default("Pending"),
  createdAt: timestamp("createdAt", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export type Product = typeof products.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
