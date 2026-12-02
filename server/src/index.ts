import express, { type ErrorRequestHandler } from "express";
import { requireStaff } from "./auth.js";
import { account } from "./chain.js";
import { config } from "./config.js";
import { connectDb } from "./db.js";
import { routes } from "./routes.js";

const app = express();
app.use(express.json());
app.use(requireStaff);
app.use(routes);

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Internal error" });
};
app.use(onError);

await connectDb();
app.listen(config.port, () => {
  console.log(`${config.dbName} server on http://localhost:${config.port}, signing as ${account.address}`);
});
