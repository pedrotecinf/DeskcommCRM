import { describe, expect, it } from "vitest";

import { atrasoDaRenovacao } from "./GuiaDoProduto";

describe("atrasoDaRenovacao", () => {
  it("renova um minuto antes de a sessão expirar", () => {
    const agora = 1_000_000_000_000;
    const expira = agora / 1000 + 600; // 10 min
    expect(atrasoDaRenovacao(expira, agora)).toBe(540_000);
  });

  it("nunca agenda para antes do mínimo, mesmo com validade curta ou já vencida", () => {
    const agora = 1_000_000_000_000;
    expect(atrasoDaRenovacao(agora / 1000 + 30, agora)).toBe(5_000);
    expect(atrasoDaRenovacao(agora / 1000 - 100, agora)).toBe(5_000);
  });

  it("aceita margem e mínimo próprios", () => {
    const agora = 2_000_000_000_000;
    expect(atrasoDaRenovacao(agora / 1000 + 100, agora, 20_000, 1_000)).toBe(80_000);
  });
});
