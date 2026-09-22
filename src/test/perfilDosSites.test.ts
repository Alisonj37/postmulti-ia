import { describe, it, expect } from "vitest";
import {
  MIGRACAO_DOS_SITES_KEY,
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

/** Põe o site dentro de um perfil, como o dono faria pela tela. */
async function porNoPerfil(kv: KV, siteId: string, profileId: string) {
  const atribuicoes = await loadAssignments(kv);
  atribuicoes[accountRef("wordpress", siteId)] = profileId;
  await kv.put("profile_assignments", JSON.stringify(atribuicoes));
}

/** Marca que a faxina inicial já passou — o estado de toda instalação depois da estreia. */
const jaPassouAFaxina = (kv: KV) => kv.put(MIGRACAO_DOS_SITES_KEY, "2026-01-01T00:00:00.000Z");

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

  it("DEPOIS da faxina, não tira o site que está no perfil de um cliente", async () => {
    // "Se um site é de um cliente eu posso criar um perfil específico para
    // esse cliente" — o dono. Uma arrumação que recolhesse sempre tornaria
    // isso impossível: o próximo F5 traria o site de volta, e a tela estaria
    // oferecendo uma ação que se desfaz sozinha.
    const kv = kvFalso();
    await jaPassouAFaxina(kv);
    const cliente = await createProfile(kv, "Digital Tec");
    await porNoPerfil(kv, "site-do-cliente", cliente.id);

    const r = await garantirPerfilDosSites(kv, ["site-do-cliente"]);

    expect(r.adotados).toBe(0);
    expect((await loadAssignments(kv))[accountRef("wordpress", "site-do-cliente")]).toBe(cliente.id);
  });

  it("DEPOIS da faxina, adota só o site solto quando há um de cada", async () => {
    const kv = kvFalso();
    await jaPassouAFaxina(kv);
    const cliente = await createProfile(kv, "Digital Tec");
    await porNoPerfil(kv, "do-cliente", cliente.id);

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

  it("DEPOIS da faxina, com tudo já organizado, não cria o perfil só para ficar vazio", async () => {
    const kv = kvFalso();
    await jaPassouAFaxina(kv);
    const cliente = await createProfile(kv, "Digital Tec");
    await porNoPerfil(kv, "unico", cliente.id);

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

// A FAXINA DE UMA VEZ.
//
// Os sites de hoje estavam espalhados pelos perfis de clientes, e juntá-los é
// o que se pediu. Ela roda uma vez e deixa uma marca; sem essa marca só
// haveria duas opções, ambas ruins — recolher sempre (e aí site nunca poderia
// morar no perfil de um cliente) ou nunca recolher (e aí os sites de hoje
// ficariam espalhados para sempre).

describe("a faxina de uma vez", () => {
  it("recolhe até o site que já estava no perfil de um cliente", async () => {
    const kv = kvFalso();
    const cliente = await createProfile(kv, "Digital Tec");
    await porNoPerfil(kv, "do-cliente", cliente.id);

    const r = await garantirPerfilDosSites(kv, ["do-cliente", "solto"]);

    expect(r.adotados).toBe(2);
    const perfil = await perfilDosSites(kv);
    const depois = await loadAssignments(kv);
    expect(depois[accountRef("wordpress", "do-cliente")]).toBe(perfil!.id);
    expect(depois[accountRef("wordpress", "solto")]).toBe(perfil!.id);
  });

  it("não mexe nas contas que não são sites", async () => {
    // Ela recolhe SITE. Uma conta do Instagram no perfil do cliente não tem
    // nada com isso.
    const kv = kvFalso();
    const cliente = await createProfile(kv, "Digital Tec");
    const atribuicoes = await loadAssignments(kv);
    atribuicoes[accountRef("meta", "m1")] = cliente.id;
    await kv.put("profile_assignments", JSON.stringify(atribuicoes));

    await garantirPerfilDosSites(kv, ["site-a"]);

    expect((await loadAssignments(kv))[accountRef("meta", "m1")]).toBe(cliente.id);
  });

  it("acontece UMA vez: o site movido à mão depois dela fica onde foi posto", async () => {
    // É o caso que o dono descreveu. Sem a marca, este teste seria impossível
    // de passar.
    const kv = kvFalso();
    await garantirPerfilDosSites(kv, ["site-a"]);

    const cliente = await createProfile(kv, "Digital Tec");
    await porNoPerfil(kv, "site-a", cliente.id);
    await garantirPerfilDosSites(kv, ["site-a"]);

    expect((await loadAssignments(kv))[accountRef("wordpress", "site-a")]).toBe(cliente.id);
  });

  it("marca-se como feita mesmo sem ter encontrado site para recolher", async () => {
    // Senão ela ficaria "pendente" e recolheria amanhã o que o dono tiver
    // organizado hoje.
    const kv = kvFalso();
    await garantirPerfilDosSites(kv, []);
    // Nada a recolher porque não havia site. A instalação ganha o primeiro
    // site depois, e o dono o põe no perfil do cliente na mesma hora.
    const cliente = await createProfile(kv, "Digital Tec");
    await porNoPerfil(kv, "site-novo", cliente.id);

    await garantirPerfilDosSites(kv, ["site-novo"]);

    expect((await loadAssignments(kv))[accountRef("wordpress", "site-novo")]).toBe(cliente.id);
  });
});
