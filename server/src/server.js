import app from "./app.js";

const port = Number(process.env.PORT) || 4000;

const server = app.listen(port, "0.0.0.0", () => {
  process.stdout.write(`M.A.R.S API listening on port ${port}\n`);
  process.stdout.write(`Swagger docs available at /api-docs\n`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
