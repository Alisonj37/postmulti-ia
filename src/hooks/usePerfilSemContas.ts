import { useEffect, useState } from "react";
import { fetchProfiles, ALL_PROFILES } from "@/services/profilesService";

/** Fontes que não são redes sociais: não contam como "conta em outro perfil". */
const FONTES_QUE_NAO_SAO_REDES = ["wordpress:", "affiliate:"];

export interface PerfilSemContas {
  nome: string;
  contasEmOutrosPerfis: number;
}

/**
 * Quando um perfil está selecionado, a lista vazia quase sempre quer dizer
 * "as contas estão em outro perfil", não "você não tem contas". Mostrar
 * "Conectar primeira rede" nesse caso fazia parecer que tudo tinha sumido.
 *
 * Devolve `undefined` enquanto carrega ou quando "Todos os perfis" está ativo
 * (aí o vazio é de verdade e quem chama mostra o aviso de sempre).
 */
export function usePerfilSemContas(): PerfilSemContas | undefined {
  const [perfil, setPerfil] = useState<PerfilSemContas>();

  useEffect(() => {
    let ativo = true;
    fetchProfiles()
      .then((estado) => {
        const id = estado.activeProfileId;
        if (!ativo || !id || id === ALL_PROFILES) return;
        const achado = estado.profiles.find((p) => p.id === id);
        if (!achado) return;
        const contasEmOutrosPerfis = Object.entries(estado.assignments ?? {}).filter(
          ([ref, dono]) => dono !== id && !FONTES_QUE_NAO_SAO_REDES.some((f) => ref.startsWith(f)),
        ).length;
        setPerfil({ nome: achado.name, contasEmOutrosPerfis });
      })
      .catch(() => {
        /* sem perfis, o aviso de sempre serve */
      });
    return () => {
      ativo = false;
    };
  }, []);

  return perfil;
}
