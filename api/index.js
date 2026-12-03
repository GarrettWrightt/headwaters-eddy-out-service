// Vercel serverless function: every /api/* request lands here (see vercel.json).
// The Express app is bundled to dist/vercel/server.cjs during `npm run vercel-build`.
import server from "../dist/vercel/server.cjs";

export default server.default;
