import type { Transaction } from "./types";

/** Pagamento da fatura de um cartão que não está conectado à Pluggy: aqui o próprio pagamento é o gasto. */
export const EXT_CARD_CAT = "Cartão não conectado";

const up = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

/**
 * A Pluggy erra bastante a categoria de lojas brasileiras (posto como "Automotivo", bar como "Compras",
 * água e condomínio como "Transferências"). Estas regras corrigem pelo nome da loja.
 * A ordem importa: vale a primeira que bater. Suas escolhas e regras sempre vencem estas.
 */
const RULES: [RegExp, string][] = [
  [/PORTOSEG/, EXT_CARD_CAT],
  // casa e contas
  [/SANASA|SABESP|SANEPAR|COPASA/, "Water"],
  [/COMGAS|COMPANHIA DE GAS|PROPANGAS/, "Gas"],
  [/CPFL|ENEL |CEMIG|NEOENERGIA/, "Electricity"],
  [/CONDOMINIO/, "Housing"],
  [/(^|\|)(CLARO|VIVO|TIM|OI)( |$)|PLANO NUCEL|TELEFONICA/, "Telecommunications"],
  [/ITAU (UNIBANCO )?HOLDING/, "Financiamento"],
  [/SEFAZ|SECRETARIA DA FAZENDA|DETRAN|EMDEC|RECEITA FEDERAL|REGISTRO CIVIL|CARTORIO|TAXA VISTO/, "Taxes"],
  // carro
  [/AUTO ?BAN|VELOE|SEM PARAR|CONECTCAR|RODOVIA BANDEIRANTES|TOLL|PEDAGIO/, "Tolls and in vehicle payment"],
  [/COMERCIO DE VEICULO|DESPACHANTE|VISTORIA/, "Automotive"],
  [/AUTO ELETRICA|AUTOELETRICA|AUTO MECANICA|CENTRO AUTOM|GARAGE ?77/, "Vehicle maintenance"],
  [/\b(AUTO )?POSTO\b|MNRBARRETOS|SEVENPITANG/, "Gas stations"],
  [/PARK\b|ESTACIONAMENTO|SELECTPARK/, "Parking"],
  [/\bUBER|UBER\*|99APP|99 ?\*|99POP/, "Taxi and ride-hailing"],
  // saúde, pet, academia, beleza
  [/PETZ|VETMASTER|VETSTEC|TECPET|COBASI|PETLOVE/, "Pet supplies and vet"],
  [/^RAIA ?\d|\bRAIA\d|DROGARIA|DROGAL|DROGASIL|FARMACIA|REMEDIO/, "Pharmacy"],
  [/WELLHUB|GYMPASS|BLUEFIT|SMART ?FIT|BOOTCAMP/, "Gyms and fitness centers"],
  [/CABELEIR|CABELOS|BARBA|BARBEARIA|NATURA (DOM|SHOP)|LOJA NATURA|COSMETIC|MAKIBELLA/, "Beleza e cuidados"],
  // comida: supermercado pelo app continua mercado
  [/AMAZON NOW/, "Groceries"],
  [/IFOOD|^IFD ?\*|\|IFD ?\*|99FOOD|ZE DELIVERY|RAPPI/, "Food delivery"],
  [/OXXO|MINUTO PA|SAM ?S? CLUB|\bSAMS\b|CARREFOUR|PAO DE ACUCAR|TAUSTE|SAVEGNAGO|SUPERMERCADO|HORTIFRUTI|REDE OBA|DIA BRASIL|LR GOMES|TRATTO|SEARA ALIMENTOS|DTB ALIMENTOS/, "Groceries"],
  [/SUBWAY|SPOLETO|BURGUER|BURGER|BULLGUER|LANCHO|LANCHES|LANCHONETE|CHOPP|CERVEJARIA|\bBAR\b|BUTECO|BOTECO|VIDOTTI|PIZZ|SORVET|GELATO|RESTAUR|TEMPERO BARRETOS|JETE ?WINNERS|DONA TEREZINHA|BRAZ CAMIP|BOALI|JERONIMO|BERRYS|TAPIOCA|CACHORRAO|ZIGPAY|^ZIG ?\*|KOREAN CHICKEN|ESPETARIA|CHURRASC|RODOSNACK|CAFETERIA|HAMBURG|FRANGO ?ASSADO/, "Eating out"],
  // assinaturas
  [/NETFLIX|DISNEY|YOUTUBE|SPOTIFY|GLOBOPLAY|GLOBO ?\*|GLOBO PREMIERE|AMAZON ?PRIME|PRIME CANAIS|AMAZON AD FREE|HBO|APPLE\.COM|GAMERS CLUB|NAOINVIABILI|APOIA\.?SE|ACCUWEATHER|\bUNPSP/, "Digital services"],
  // compras
  [/AMAZON|SHOPEE|SHPP|MERCADO ?LIVRE|MERCADO\*|MAGALU|OBVIOUS/, "Shopping"],
  [/CASAS BAHIA|LEROY MERLIN|MARAVILHAS DO LAR|CENTER PANOS|CASA DOS REPAROS/, "Houseware"],
];

/** O que faz a compra por aplicativo continuar sendo mercado. */
const GROCERY_IN_APP = /COMPANHIA BRASILEI|MERCADO|HORTIFRUTI|SUPERMERC|CARREFOUR|PAO DE ACUCAR/;

export function smartCategory(t: Transaction): string {
  const d = up(`${t.description}|${t.merchant || ""}`);
  for (const [re, cat] of RULES) {
    if (!re.test(d)) continue;
    if (cat === "Food delivery" && GROCERY_IN_APP.test(d) && /groceries|mercado/i.test(t.category)) return t.category;
    return cat;
  }
  return t.category;
}
