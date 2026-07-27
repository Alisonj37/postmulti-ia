import { BRANDS, brandTextStyle } from "./brands";

/**
 * Letreiro com os nomes das redes, cada um na cor da própria marca,
 * deslizando de um lado para o outro.
 *
 * A lista é renderizada duas vezes lado a lado e a faixa anda exatamente
 * metade da largura: quando a primeira cópia sai da tela, a segunda está no
 * lugar exato de onde a primeira começou, então o laço não tem emenda
 * visível. A segunda cópia é aria-hidden para o leitor de tela não repetir
 * os nomes.
 */
export default function PlatformMarquee() {
  const row = (hidden: boolean) => (
    <div className="flex items-center gap-10 sm:gap-16 pr-10 sm:pr-16 shrink-0" aria-hidden={hidden}>
      {BRANDS.map((b) => (
        <span
          key={b.name}
          className="text-2xl sm:text-4xl font-extrabold tracking-tight whitespace-nowrap"
          style={{ fontFamily: "var(--font-display)", ...brandTextStyle(b) }}
        >
          {b.name}
        </span>
      ))}
    </div>
  );

  return (
    <div className="marquee-mask relative overflow-hidden py-2">
      <div className="marquee-track flex w-max">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
