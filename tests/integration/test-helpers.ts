/**
 * Shared test helpers for integration tests.
 * Uses direct session injection to avoid passport singleton issues.
 */
import express from "express";
import type { Request, Response, NextFunction } from "express";
import type { IStorage } from "../../server/storage";

declare global {
  namespace Express {
    interface User {
      id: string;
      username: string;
      password: string;
      userType: string;
      organizationId: string;
      role: "admin" | "editor" | "viewer";
      emailVerified: boolean;
    }
  }
}

export type TestUser = Express.User;

/**
 * Create an Express middleware that simulates an authenticated user.
 * Avoids passport session complications in tests.
 */
export function mockAuthMiddleware(user: TestUser | null) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (user) {
      req.user = user;
      req.isAuthenticated = () => true;
    } else {
      req.isAuthenticated = () => false;
    }
    next();
  };
}

/**
 * Build a minimal Express app with mock authentication.
 */
export async function buildTestApp(
  storage: IStorage,
  authenticatedUser: TestUser | null = null
) {
  const app = express();
  app.use(express.json());
  app.use(mockAuthMiddleware(authenticatedUser));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (!req.logout) {
      req.logout = (cb?: (err: Error | null) => void) => {
        req.user = undefined;
        req.isAuthenticated = () => false;
        if (cb) cb(null);
      };
    }
    if (!req.login) {
      req.login = (user: any, cb: (err: Error | null) => void) => {
        req.user = user;
        req.isAuthenticated = () => true;
        cb(null);
      };
    }
    next();
  });

  const http = await import("http");
  const server = http.createServer(app);
  const { registerRoutes } = await import("../../server/routes");
  await registerRoutes(server, app);

  return app;
}
