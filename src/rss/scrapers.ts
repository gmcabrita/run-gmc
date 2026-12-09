import { Record } from "effect";
import type { Effect } from "effect";
import type { HttpClient } from "effect/http";
import type { GenericCacheKv } from "@platform/Kv";
import type { RelayHttpClient } from "@platform/RelayHttpClient";
import type { WorkerEnv } from "@platform/WorkerEnv";
import type { RSSData } from "@rss/types";

export { cacheAgendaLx } from "./scrapers/agendaLx";
import { get as adAgeNews } from "./scrapers/adAgeNews";
import { get as adsOfTheWorldBlog } from "./scrapers/adsOfTheWorldBlog";
import { get as agendaLxPdf } from "./scrapers/agendaLxPdf";
import { get as autoRegulacaoPublicitariaDeliberacoes } from "./scrapers/autoRegulacaoPublicitariaDeliberacoes";
import { get as azerpasBlog } from "./scrapers/azerpasBlog";

import { get as anteEstreias } from "./scrapers/anteEstreias";
import { get as campaignLive } from "./scrapers/campaignLive";
import { get as ccbEventos } from "./scrapers/ccbEventos";
import { get as cinecartaz } from "./scrapers/cinecartaz";
import { get as ccpjDestaques } from "./scrapers/ccpjDestaques";
import { get as clubeDaCriatividadeNoticias } from "./scrapers/clubeDaCriatividadeNoticias";
import { get as cmJornalTvMedia } from "./scrapers/cmJornalTvMedia";
import { get as colossusArticles } from "./scrapers/colossusArticles";
import { get as culturgestEventos } from "./scrapers/culturgestEventos";
import { get as dansvetlovArticles } from "./scrapers/dansvetlovArticles";
import { get as dentsuNewsReleases } from "./scrapers/dentsuNewsReleases";
import { get as dnMedia } from "./scrapers/dnMedia";
import { get as cinemateca } from "./scrapers/cinemateca";
import { get as cinemaxRtpPassatempos } from "./scrapers/cinemaxRtpPassatempos";
import { get as epicFreeDesktopGames } from "./scrapers/epicFreeDesktopGames";
import {
  getAndroid as epicFreeAndroidGames,
  getiOS as epicFreeiOSGames,
} from "./scrapers/epicFreeMobileGames";
import { get as ercDeliberacoes } from "./scrapers/ercDeliberacoes";
import { get as ercNoticias } from "./scrapers/ercNoticias";
import { get as expressoMedia } from "./scrapers/expressoMedia";
import { get as filmspotEstreias } from "./scrapers/filmspotEstreias";
import { get as ftMedia } from "./scrapers/ftMedia";
import { get as fundoAmbiental } from "./scrapers/fundoAmbiental";
import { get as imagensDeMarca } from "./scrapers/imagensDeMarca";
import { get as impresaComunicados } from "./scrapers/impresaComunicados";
import { get as impresaInvestidores } from "./scrapers/impresaInvestidores";
import { get as informacaoLisboa } from "./scrapers/informacaoLisboa";
import { get as informacaoLisboaAgenda } from "./scrapers/informacaoLisboaAgenda";
import { get as jeremyEvansBlog } from "./scrapers/jeremyEvansBlog";
import { get as jnMedia } from "./scrapers/jnMedia";
import { get as jornalDeNegociosMedia } from "./scrapers/jornalDeNegociosMedia";
import { get as kernelShBlog } from "./scrapers/kernelShBlog";
import { get as kirShatrovBlog } from "./scrapers/kirShatrovBlog";
import { get as kitLangtonBlog } from "./scrapers/kitLangtonBlog";
import { get as lbbonlineInternational } from "./scrapers/lbbonlineInternational";
import { get as marktestBaremeRadioRank } from "./scrapers/marktestBaremeRadioRank";
import { get as marktestPodScope } from "./scrapers/marktestPodScope";
import { get as mfeMediaForEuropeDocuments } from "./scrapers/mfeMediaForEuropeDocuments";
import { get as nimas } from "./scrapers/nimas";
import { get as observadorMedia } from "./scrapers/observadorMedia";
import { getParlamentoCccjd as parlamentoCccjd } from "./scrapers/parlamentoCccjd";
import { get as peetBlog } from "./scrapers/peetBlog";
import { get as popMartNewArrivals } from "./scrapers/popMartNewArrivals";
import { get as pressGazetteLatest } from "./scrapers/pressGazetteLatest";
import { get as primeFreeGames } from "./scrapers/primeFreeGames";
import { get as publicoMedia } from "./scrapers/publicoMedia";
import { get as reutersMediaTelecom } from "./scrapers/reutersMediaTelecom";
import { get as rtpConselhoGeralIndependente } from "./scrapers/rtpConselhoGeralIndependente";
import { get as rtpInformacaoAnual } from "./scrapers/rtpInformacaoAnual";
import { get as rtpPlanoAtividadeOrcamento } from "./scrapers/rtpPlanoAtividadeOrcamento";
import { get as rtpRelatorioServicoPublico } from "./scrapers/rtpRelatorioServicoPublico";
import { get as sqliteNews } from "./scrapers/sqliteNews";
import { get as theDrumLatest } from "./scrapers/theDrumLatest";
import { get as bbcMediaCentreLatestNews } from "./scrapers/bbcMediaCentreLatestNews";
import { get as berserk } from "./scrapers/berserk";
import { get as brokenBrowserBlog } from "./scrapers/brokenBrowserBlog";
import { get as uciPromocoes } from "./scrapers/uciPromocoes";
import { get as viralAgendaAlmada } from "./scrapers/viralAgendaAlmada";
import { get as waltDisneyPressReleases } from "./scrapers/waltDisneyPressReleases";
import { get as wsjBusinessMedia } from "./scrapers/wsjBusinessMedia";

export type ScraperServices = HttpClient.HttpClient | RelayHttpClient | WorkerEnv | GenericCacheKv;

export type Scraper = Effect.Effect<RSSData, Error, ScraperServices>;

export const scrapers = {
  adAgeNews,
  adsOfTheWorldBlog,
  agendaLxPdf,
  anteEstreias,
  autoRegulacaoPublicitariaDeliberacoes,
  azerpasBlog,
  bbcMediaCentreLatestNews,
  berserk,
  brokenBrowserBlog,
  campaignLive,
  ccbEventos,
  ccpjDestaques,
  cinecartaz,
  cinemateca,
  cinemaxRtpPassatempos,
  clubeDaCriatividadeNoticias,
  cmJornalTvMedia,
  colossusArticles,
  culturgestEventos,
  dansvetlovArticles,
  dentsuNewsReleases,
  dnMedia,
  epicFreeAndroidGames,
  epicFreeDesktopGames,
  epicFreeiOSGames,
  ercDeliberacoes,
  ercNoticias,
  expressoMedia,
  filmspotEstreias,
  ftMedia,
  fundoAmbiental,
  imagensDeMarca,
  impresaComunicados,
  impresaInvestidores,
  informacaoLisboa,
  informacaoLisboaAgenda,
  jeremyEvansBlog,
  jnMedia,
  jornalDeNegociosMedia,
  kernelShBlog,
  kirShatrovBlog,
  kitLangtonBlog,
  lbbonlineInternational,
  marktestBaremeRadioRank,
  marktestPodScope,
  mfeMediaForEuropeDocuments,
  nimas,
  observadorMedia,
  parlamentoCccjd,
  peetBlog,
  popMartNewArrivals,
  pressGazetteLatest,
  primeFreeGames,
  publicoMedia,
  reutersMediaTelecom,
  rtpConselhoGeralIndependente,
  rtpInformacaoAnual,
  rtpPlanoAtividadeOrcamento,
  rtpRelatorioServicoPublico,
  sqliteNews,
  theDrumLatest,
  uciPromocoes,
  viralAgendaAlmada,
  waltDisneyPressReleases,
  wsjBusinessMedia,
} satisfies Record<string, Scraper>;

export type FeedName = keyof typeof scrapers;

export const feedNames = Record.keys(scrapers);
