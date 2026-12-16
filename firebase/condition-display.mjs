// Brief references for the existing Turnspire conditions, based on the D&D 2024 Free Rules.
const conditions = {
  agarrado: ['M7 17l4-4m2-2 4-4M9 19H6a3 3 0 0 1 0-6h4m4-2h4a3 3 0 0 0 0-6h-3', 'Deslocamento zero. Ataques contra alvos diferentes de quem está agarrando têm desvantagem.'],
  amedrontado: ['M12 3 2 20h20L12 3zm0 6v5m0 2v1', 'Desvantagem em ataques e testes enquanto vê a fonte do medo. Não pode se aproximar dela voluntariamente.'],
  atordoado: ['M12 2v6m0 8v6M2 12h6m8 0h6M5 5l3 3m8 8 3 3m0-14-3 3m-8 8-3 3', 'Fica incapacitado e falha em salvaguardas de Força e Destreza. Ataques contra você têm vantagem.'],
  caído: ['M3 19h18M6 15l5-2 4 2 5-1M8 11a2 2 0 1 0-4 0 2 2 0 0 0 4 0z', 'Seus ataques têm desvantagem. Ataques contra você têm vantagem de perto e desvantagem à distância.'],
  cego: ['M3 3l18 18M10 5l2-.2c5 0 8 3.7 10 7.2a17 17 0 0 1-3.2 4M6 6.8A18 18 0 0 0 2 12c2 3.5 5 7.2 10 7.2a10 10 0 0 0 4.5-1.1', 'Falha em testes que exigem visão. Seus ataques têm desvantagem e ataques contra você têm vantagem.'],
  enfeitiçado: ['M12 20C9 17 3 13 3 8.5 3 4 9 3 12 7c3-4 9-3 9 1.5 0 4.5-6 8.5-9 11.5z', 'Não pode atacar quem enfeitiçou você. Essa criatura tem vantagem para interagir socialmente com você.'],
  envenenado: ['M9 3h6m-5 0v6l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M7 15h10m-6 2h2', 'Desvantagem em jogadas de ataque e testes de atributo.'],
  exaustão: ['M4 7h14v10H4zm14 3h2v4h-2M7 10v4', 'Cada nível reduz os testes de d20 em 2 e o deslocamento em 1,5 m. O sexto nível é fatal.'],
  impedido: ['M4 5h16v14H4zm0 0 16 14M20 5 4 19M12 5v14', 'Deslocamento zero, desvantagem em ataques e salvaguardas de Destreza. Ataques contra você têm vantagem.'],
  incapacitado: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM6 18 18 6', 'Sem ações, ações bônus ou reações. Perde a concentração e não pode falar.'],
  inconsciente: ['M19 15A8 8 0 0 1 9 5a8 8 0 1 0 10 10zM17 3v6m-3-3h6', 'Fica incapacitado e caído. Ataques próximos que acertam se tornam críticos.'],
  invisível: ['M7 20v-2a5 5 0 0 1 10 0v2M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM3 8h3m12 6h3M3 14h3', 'Vantagem na iniciativa e em ataques. Ataques contra você têm desvantagem quando não conseguem vê-lo.'],
  paralisado: ['M12 3v18M4.2 7.5l15.6 9m0-9-15.6 9M9 5l3 3 3-3m-6 14 3-3 3 3', 'Fica incapacitado, com deslocamento zero. Falha em salvaguardas de Força e Destreza e sofre críticos de perto.'],
  petrificado: ['M3 16 7 6l9-2 5 9-5 7H7zm4-10 5 7 9 0m-9 0 4 7', 'Transforma-se em matéria sólida, fica incapacitado e ganha resistência a todo dano.'],
  surdo: ['M17 10a5 5 0 0 0-10 0c0 2 1 3 2 4 1 1 1 3 2 4 1 2 5 2 6-1M3 3l18 18', 'Não pode ouvir e falha em testes que exigem audição.'],
};

const customIcon = 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z';

const alternateIcons = {
  star: 'M12 2l3 6.5 7 1-5 4.9 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-4.9 7-1z',
  focus: customIcon,
  ward: 'M12 3l8 3v6c0 4-3 7-8 9-5-2-8-5-8-9V6z',
  spark: 'M13 2 4 14h7l-1 8 10-13h-7z',
};

export function conditionDisplay(key, icon) {
  const [path, description] = Object.hasOwn(conditions, key) ? conditions[key] : [customIcon, 'Efeito personalizado.'];
  const shape = Object.hasOwn(alternateIcons, icon) ? alternateIcons[icon] : path;
  return {
    description,
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shape}"/></svg>`,
  };
}
