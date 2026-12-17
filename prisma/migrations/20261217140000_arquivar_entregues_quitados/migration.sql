ALTER TABLE "QuadroCartao" ADD COLUMN "entrouEmEntregueEm" TIMESTAMP(3);

UPDATE "QuadroCartao" AS cartao
SET "entrouEmEntregueEm" = COALESCE((
  SELECT evento."criadoEm"
  FROM "QuadroComentario" AS evento
  WHERE evento."cartaoId" = cartao.id AND evento.atividade
    AND (evento.texto = 'Reabriu o cartão.'
      OR (evento.texto LIKE 'Moveu o cartão de %'
        AND right(evento.texto, length(' para “' || coluna.nome || '”.')) = ' para “' || coluna.nome || '”.')
      OR evento.texto = 'Criou o cartão em “' || coluna.nome || '”.')
  ORDER BY evento."criadoEm" DESC, evento.id DESC
  LIMIT 1
), CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
FROM "QuadroColuna" AS coluna
WHERE cartao."colunaId" = coluna.id AND NOT coluna.arquivada
  AND cartao."arquivadoEm" IS NULL AND cartao."excluidoEm" IS NULL
  AND lower(btrim(coluna.nome)) IN ('entregue', 'entregues');

CREATE INDEX "QuadroCartao_entrouEmEntregueEm_ativos_idx"
  ON "QuadroCartao"("entrouEmEntregueEm")
  WHERE "entrouEmEntregueEm" IS NOT NULL AND "arquivadoEm" IS NULL AND "excluidoEm" IS NULL;

CREATE FUNCTION registrar_entrada_em_entregue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."colunaId" = OLD."colunaId" AND (OLD."arquivadoEm" IS NULL OR NEW."arquivadoEm" IS NOT NULL) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM "QuadroColuna" WHERE id = NEW."colunaId" AND NOT arquivada
    AND lower(btrim(nome)) IN ('entregue', 'entregues')) THEN
    NEW."entrouEmEntregueEm" := CURRENT_TIMESTAMP AT TIME ZONE 'UTC';
  ELSE
    NEW."entrouEmEntregueEm" := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER quadro_registrar_entrada_entregue
BEFORE INSERT OR UPDATE OF "colunaId", "arquivadoEm" ON "QuadroCartao"
FOR EACH ROW EXECUTE FUNCTION registrar_entrada_em_entregue();
