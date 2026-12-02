// Starts the institution servers for a simulation run and talks to them over HTTP,
// the way an institution's staff app would.

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";

const serverDir = resolve(import.meta.dirname, "../../server");
const tsx = resolve(serverDir, "node_modules/.bin/tsx");

export interface InstitutionServer {
  name: string;
  url: string;
  token: string;
  process: ChildProcess;
}

/** Creates a simulation staff member, then starts the server with the institution's env file. */
export async function startServer(key: string, port: number, name: string): Promise<InstitutionServer> {
  const envFile = `--env-file=env/${key}.env`;
  const output = execFileSync(tsx, [envFile, "src/add-staff.ts", `Simulation staff (${name})`, "simulator"], {
    cwd: serverDir,
    encoding: "utf8",
  });
  const token = output.match(/Token: (\w+)/)![1];

  const child = spawn(tsx, [envFile, "src/index.ts"], { cwd: serverDir, stdio: ["ignore", "ignore", "inherit"] });
  const url = `http://localhost:${port}`;
  await waitUntilUp(url);
  return { name, url, token, process: child };
}

async function waitUntilUp(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${url}/inbox`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`Server at ${url} did not start`);
}

export async function call(server: InstitutionServer, path: string, body?: object) {
  const res = await fetch(server.url + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${server.token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, data: await res.json() };
}

/** POSTs a step and fails the run if the server refuses it. */
export async function post(server: InstitutionServer, path: string, body: object = {}) {
  const r = await call(server, path, body);
  if (!r.ok) throw new Error(`${server.name} POST ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
