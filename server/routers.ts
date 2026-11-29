import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { invoices, products, sales, users } from "../drizzle/schema";
import { hashPassword, PASSWORD_MIN_LENGTH, verifyPassword } from "./auth/password";
import { requireSessionConfiguration } from "./auth/config";
import { getDb, getUserByEmail } from "./db";
import { getSessionCookieOptions } from "./_core/cookies";
import { sdk } from "./_core/sdk";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, managerProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";

const productInput = z.object({
  name: z.string().min(1),
  sku: z.string().min(1),
  category: z.string().min(1),
  supplier: z.string().optional(),
  price: z.number().int().nonnegative(),
  cost: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative(),
  reorderPoint: z.number().int().nonnegative(),
  condition: z.enum(["New", "Used", "Refurbished"]),
});

const localAuthInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(128),
  rememberMe: z.boolean().default(false),
});

const registrationInput = localAuthInput.extend({
  name: z.string().trim().min(2).max(120),
});

async function issueLocalSession(ctx: { req: any; res: any }, user: { openId: string; name: string | null; email: string | null; sessionVersion: number }, rememberMe: boolean) {
  const sessionDuration = rememberMe ? ONE_YEAR_MS : 8 * 60 * 60 * 1000;
  const token = await sdk.createSessionToken(user.openId, {
    name: user.name || user.email || "Store user",
    sessionVersion: user.sessionVersion,
    expiresInMs: sessionDuration,
  });
  const cookieOptions = getSessionCookieOptions(ctx.req);
  ctx.res.cookie(COOKIE_NAME, token, rememberMe ? { ...cookieOptions, maxAge: ONE_YEAR_MS } : cookieOptions);
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => {
      const user = opts.ctx.user;
      if (!user) return null;
      return {
        id: user.id,
        openId: user.openId,
        name: user.name,
        email: user.email,
        loginMethod: user.loginMethod,
        role: user.role,
        accountStatus: user.accountStatus,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        lastSignedIn: user.lastSignedIn,
      };
    }),
    register: publicProcedure.input(registrationInput).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Account service is temporarily unavailable." });
      const existing = await getUserByEmail(input.email);
      if (existing) throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
      const passwordHash = await hashPassword(input.password);
      try {
        await db.insert(users).values({
          openId: `local:${randomUUID()}`, name: input.name, email: input.email,
          passwordHash, loginMethod: "password", role: "staff", accountStatus: "pending",
        });
      } catch (error) {
        const duplicate = typeof error === "object" && error !== null && "code" in error && error.code === "23505";
        if (duplicate) throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
        throw error;
      }
      // Registration requests cannot self-approve or receive a session.
      return { status: "pending" as const };
    }),
    login: publicProcedure.input(localAuthInput).mutation(async ({ input, ctx }) => {
      const database = await getDb();
      if (!database) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Account service is temporarily unavailable." });
      const user = await getUserByEmail(input.email);
      const valid = await verifyPassword(input.password, user?.passwordHash);
      if (!user || !valid) throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid email or password." });
      if (user.accountStatus !== "active") {
        throw new TRPCError({ code: "FORBIDDEN", message: user.accountStatus === "pending"
          ? "Your account is awaiting administrator approval."
          : "This account has been disabled. Contact your administrator." });
      }
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Account service is temporarily unavailable." });
      try {
        requireSessionConfiguration();
      } catch {
        throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Sign-in is not configured. Contact your administrator." });
      }
      await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, user.id));
      await issueLocalSession(ctx, user, input.rememberMe);
      return { user: { id: user.id, name: user.name, email: user.email, role: user.role } } as const;
    }),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      // Logout revokes all existing sessions for this user, not merely the browser cookie.
      try {
        if (ctx.user) {
          const db = await getDb();
          if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Cannot revoke session while database is unavailable." });
          await db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, ctx.user.id));
        }
        return { success: true } as const;
      } finally {
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.clearCookie(COOKIE_NAME, cookieOptions);
      }
    }),
  }),

  admin: router({
    pendingUsers: adminProcedure.query(async () => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Database is not available." });
      return db.select({ id: users.id, name: users.name, email: users.email, createdAt: users.createdAt })
        .from(users).where(eq(users.accountStatus, "pending")).orderBy(desc(users.createdAt));
    }),
    approveUser: adminProcedure.input(z.object({ userId: z.number().int().positive() })).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Database is not available." });
      const pending = await db.select({ id: users.id }).from(users)
        .where(sql`${users.id} = ${input.userId} AND ${users.accountStatus} = 'pending'`).limit(1);
      if (!pending.length) throw new TRPCError({ code: "NOT_FOUND", message: "Pending account not found." });
      await db.update(users).set({ accountStatus: "active" })
        .where(sql`${users.id} = ${input.userId} AND ${users.accountStatus} = 'pending'`);
      return { success: true } as const;
    }),
    users: adminProcedure.query(async () => {
      const db = await getDb();
      if (!db) return [];
      return db.select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        accountStatus: users.accountStatus,
        lastSignedIn: users.lastSignedIn,
      }).from(users).orderBy(desc(users.lastSignedIn));
    }),
    updateUserRole: adminProcedure.input(z.object({
      userId: z.number().int().positive(),
      role: z.enum(["admin", "manager", "staff"]),
    })).mutation(async ({ input, ctx }) => {
      if (input.userId === ctx.user.id && input.role !== "admin") {
        throw new Error("An administrator cannot remove their own admin access");
      }
      const db = await getDb();
      if (!db) throw new Error("Database is not available");
      await db.update(users).set({ role: input.role }).where(eq(users.id, input.userId));
      return { success: true } as const;
    }),
  }),

  store: router({
    // Staff can operate the catalog, but supplier costs are not returned to the client.
    products: protectedProcedure.query(async () => {
      const db = await getDb();
      if (!db) return [];
      return db.select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        category: products.category,
        price: products.price,
        stock: products.stock,
        reorderPoint: products.reorderPoint,
        condition: products.condition,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
      }).from(products).orderBy(desc(products.createdAt));
    }),
    createProduct: managerProcedure.input(productInput).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database is not available");
      await db.insert(products).values(input);
      return { success: true } as const;
    }),
    updateProduct: managerProcedure.input(productInput.extend({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database is not available");
      const { id, ...values } = input;
      await db.update(products).set(values).where(eq(products.id, id));
      return { success: true } as const;
    }),
    deleteProduct: adminProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database is not available");
      await db.delete(products).where(eq(products.id, input.id));
      return { success: true } as const;
    }),
    // Financial history is manager/admin only; staff may still record a POS sale.
    invoices: managerProcedure.query(async () => {
      const db = await getDb();
      return db ? db.select().from(invoices).orderBy(desc(invoices.createdAt)) : [];
    }),
    sales: managerProcedure.query(async () => {
      const db = await getDb();
      return db ? db.select().from(sales).orderBy(desc(sales.createdAt)) : [];
    }),
    recordSale: protectedProcedure.input(z.object({
      invoiceNumber: z.string().min(1),
      customerName: z.string().min(1),
      subtotal: z.number().int().nonnegative(),
      discount: z.number().int().nonnegative(),
      tax: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
      status: z.enum(["Pending", "Paid"]).default("Pending"),
    })).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database is not available");
      await db.insert(sales).values(input);
      await db.insert(invoices).values({
        invoiceNumber: input.invoiceNumber,
        customerName: input.customerName,
        total: input.total,
        status: input.status,
      });
      return { success: true } as const;
    }),
  }),
});

export type AppRouter = typeof appRouter;
