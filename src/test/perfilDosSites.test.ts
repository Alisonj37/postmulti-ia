import { describe, it, expect } from "vitest";
import {
  NOME_DO_PERFIL_DOS_SITES,
  accountRef,
  createProfile,
  garantirPerfilDosSites,
  loadAssignments,
  loadProfiles,
} from "../../cf-shared/profiles";

// OS SITES WORDPRESS SE ORGANIZAM SOZINHOS.
//
// Site de conteúdo é trabalho de outra natureza, e quem conecta um site entra
// pela tela do Content Studio — não passa em Perfis para arrumá-lo. Então a
// arrumação acontece na leitura dos perfis.
//
// O que estes testes guardam não é que ela organiza: é o que ela se RECUSA a
// mexer. Uma arrumação automática que desfaz a organização feita à mão é pior
// do que nenhuma.

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    delete: async (k: string) => void dados.delete(k),
  };
}

type KV = ReturnType<typeof kvFalso>;
const perfilDosSites = async (kv: KV) =>
  (await loadProfiles(kv)).find((p) => p.name === NOME_DO_PERFIL_DOS_SITES);

describe("o perfil automático dos sites", () => {
  it("nasce com os sites dentro", async () => {
    const kv = kvFalso();
    const r = await garantirPerfilDosSites(kv, ["site-a", "site-b"]);

    expect(r.criado?.name).toBe(NOME_DO_PERFIL_DOS_SITES);
    expect(r.adotados).toBe(2);

    const perfil = await perfilDosSites(kv);
    const atribuicoes = await loadAssignments(kv);
    expect(atribuicoes[accountRef("wordpress", "site-a")]).toBe(perfil!.id);
    expect(atribuicoes[accountRef("wordpress", "site-b")]).toBe(perfil!.id);
  });

  it("chamada duas vezes não cria um segundo perfil nem remexe nada", async () => {
    // Ela roda em toda leitura da tela de Perfis. Se não fosse idempotente,
    // abrir a tela duas vezes encheria a lista de perfis repetidos.
    const kv = kvFalso();
    await garantirPerfilDosSites(kv, ["site-a"]);
    const antes = JSON.stringify(await loadAssignments(kv));

    const segunda = await garantirPerfilDosSites(kv, ["site-a"]);

    expect(segunda.criado).toBeUndefined();
    expect(segunda.adotados).toBe(0);
    expect((await loadProfiles(kv)).filter((p) => p.name === NOME_DO_PERFIL_DOS_SITES)).toHaveLength(1);
    expect(JSON.stringify(await loadAssignments(kv))).toBe(antes);
  });

  it("NÃO tira o site que já está no perfil de um cliente", async () => {
    // O site de conteúdo pertence ao nicho tanto quanto as contas sociais
    // dele. Quem o pôs no perfil do cliente decidiu isso — arrastá-lo para cá
    // desfaria a organização em nome de "organizar".
    const kv = kvFalso();
    const cliente = await createProfile(kv, "Digital Tec");
    const atribuicoes = await loadAssignments(kv);
    atribuicoes[accountRef("wordpress", "site-do-cliente")] = cliente.id;
    await kv.put("profile_assignments", JSON.stringify(atribuicoes));

    const r = await garantirPerfilDosSites(kv, ["site-do-cliente"]);

    expect(r.adotados).toBe(0);
    expect((await loadAssignments(kv))[accountRef("wordpress", "site-do-cliente")]).toBe(cliente.id);
  });

  it("adota só o site solto quando há um de cada", async () => {
    const kv = kvFalso();
    const cliente = await createProfile(kv, "Digital Tec");
    const atribuicoes = await loadAssignments(kv);
    atribuicoes[accountRef("wordpress", "do-cliente")] = cliente.id;
    await kv.put("profile_assignments", JSON.stringify(atribuicoes));

    const r = await garantirPerfilDosSites(kv, ["do-cliente", "solto"]);

    expect(r.adotados).toBe(1);
    const depois = await loadAssignments(kv);
    expect(depois[accountRef("wordpress", "do-cliente")]).toBe(cliente.id);
    expect(depois[accountRef("wordpress", "solto")]).toBe((await perfilDosSites(kv))!.id);
  });

  it("sem site nenhum não cria perfil vazio", async () => {
    // Perfil vazio na tela de quem nunca usou WordPress é sujeira, não
    // arrumação.
    const kv = kvFalso();
    const r = await garantirPerfilDosSites(kv, []);

    expect(r.criado).toBeUndefined();
    expect(await loadProfiles(kv)).toHaveLength(0);
  });

  it("todos os sites já organizados: não cria o perfil só para ficar vazio", async () => {
    const kv = kvFalso();
    const cliente = await createProfile(kv, "Digital Tec");
    const atribuicoes = await loadAssignments(kv);
    atribuicoes[accountRef("wordpress", "unico")] = cliente.id;
    await kv.put("profile_assignments", JSON.stringify(atribuicoes));

    await garantirPerfilDosSites(kv, ["unico"]);

    expect(await perfilDosSites(kv)).toBeUndefined();
  });

  it("reusa o perfil existente em vez de recusar pelo nome repetido", async () => {
    // `createProfile` lança quando o nome já existe. Chamar sem procurar antes
    // quebraria a leitura da tela inteira para quem criou o perfil à mão.
    const kv = kvFalso();
    const aMao = await createProfile(kv, NOME_DO_PERFIL_DOS_SITES);

    const r = await garantirPerfilDosSites(kv, ["site-a"]);

    expect(r.criado).toBeUndefined();
    expect((await loadAssignments(kv))[accountRef("wordpress", "site-a")]).toBe(aMao.id);
  });

  it("devolve perfis e atribuições já com o que mudou", async () => {
    // A rota responde com o que esta função devolve. Se ela entregasse a
    // leitura velha, a tela só veria o perfil novo no próximo F5.
    const kv = kvFalso();
    const r = await garantirPerfilDosSites(kv, ["site-a"]);

    expect(r.profiles.some((p) => p.name === NOME_DO_PERFIL_DOS_SITES)).toBe(true);
    expect(r.assignments[accountRef("wordpress", "site-a")]).toBe(r.criado!.id);
  });

  it("sem KV não quebra", async () => {
    const r = await garantirPerfilDosSites(undefined, ["site-a"]);
    expect(r.adotados).toBe(0);
    expect(r.criado).toBeUndefined();
  });
});
