import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { storage } from "./storage";
import type { Express } from "express";
import { isDemoUsername, isProduction } from "./beta";

const scryptAsync = promisify(scrypt);

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const buf = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${buf.toString("hex")}.${salt}`;
}

export async function comparePasswords(supplied: string, stored: string): Promise<boolean> {
  const [hashed, salt] = stored.split(".");
  if (!hashed || !salt) return false;
  const hashedBuf = Buffer.from(hashed, "hex");
  const suppliedBuf = (await scryptAsync(supplied, salt, 64)) as Buffer;
  return timingSafeEqual(hashedBuf, suppliedBuf);
}

export function sessionCookieOptions(): session.CookieOptions {
  // Replit's embedded development preview is cross-site to the workspace.
  // CHIPS keeps its cookie partitioned to that top-level site without opening
  // production cookies to third-party contexts.
  const embeddedPreview = process.env.NODE_ENV === "development" && !!process.env.REPLIT_DEV_DOMAIN;
  return {
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: embeddedPreview ? "none" : "lax",
    secure: embeddedPreview || process.env.NODE_ENV === "production",
    partitioned: embeddedPreview,
  };
}

export function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) {
    console.error("[FATAL] SESSION_SECRET environment variable is not set. Refusing to start.");
    process.exit(1);
  }

  const PgStore = connectPgSimple(session);

  app.use(
    session({
      store: new PgStore({
        conString: process.env.DATABASE_URL,
        tableName: "sessions",
        createTableIfMissing: true,
      }),
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: sessionCookieOptions(),
    })
  );

  app.use(passport.initialize());
  app.use(passport.session());

  passport.use(
    new LocalStrategy(async (username, password, done) => {
      try {
        if (isProduction() && isDemoUsername(username)) {
          return done(null, false, { message: "Invalid username or password" });
        }
        const user = await storage.getUserByUsername(username);
        if (!user) return done(null, false, { message: "Invalid username or password" });
        const valid = await comparePasswords(password, user.password);
        if (!valid) return done(null, false, { message: "Invalid username or password" });
        return done(null, user);
      } catch (err) {
        return done(err);
      }
    })
  );

  passport.serializeUser((user: any, done) => done(null, user.id));
  passport.deserializeUser(async (id: string, done) => {
    try {
      const user = await storage.getUser(id);
      if (user && isProduction() && isDemoUsername(user.username)) return done(null, false);
      done(null, user || false);
    } catch (err) {
      done(err);
    }
  });
}
