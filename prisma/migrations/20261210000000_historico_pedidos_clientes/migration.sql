CREATE TABLE "PedidoCliente" (
    "cartao" TEXT NOT NULL,
    "telefone" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "resumo" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PedidoCliente_pkey" PRIMARY KEY ("cartao")
);

CREATE INDEX "PedidoCliente_telefone_criadoEm_idx" ON "PedidoCliente"("telefone", "criadoEm");
