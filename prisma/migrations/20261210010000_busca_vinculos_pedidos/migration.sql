ALTER TABLE "PedidoCliente" ADD COLUMN "numero" TEXT;

UPDATE "PedidoCliente"
SET "numero" = NULLIF(ltrim(substring(lower("titulo") from '^[[:space:]]*(?:pedido[[:space:]]+)?#?[[:space:]]*([0-9]{1,12})[[:space:]]*[-–—]'), '0'), '');

CREATE INDEX "PedidoCliente_numero_idx" ON "PedidoCliente"("numero");

CREATE TABLE "PedidoClienteVinculo" (
    "cartao" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    CONSTRAINT "PedidoClienteVinculo_pkey" PRIMARY KEY ("cartao", "clienteId"),
    CONSTRAINT "PedidoClienteVinculo_cartao_fkey" FOREIGN KEY ("cartao") REFERENCES "PedidoCliente"("cartao") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PedidoClienteVinculo_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "PedidoClienteVinculo_clienteId_idx" ON "PedidoClienteVinculo"("clienteId");
