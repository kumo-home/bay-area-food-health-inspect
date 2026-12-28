import type { OfficeRow } from '../lib/offices';
import type { Landmark, Spot } from '../map/landmarks';

/**
 * What one region's file exports. Code reads the current one with `import * as region from '#region'`;
 * vite.config.ts points #region at the file being built, so a page never carries another region's data.
 * Named exports, not one object, let the timeline worker leave out what it does not use.
 */
export interface Region {
  /** Same id as in server/regions.py */
  id: string;
  /** Doors carry a rating: the map shows every shop with its rating and points, not only recent problems.
   * Same as in server/regions.py */
  rated: boolean;
  /** 500 9th Ave N and 500 9th Ave S are different places */
  quadrants: boolean;
  /** Goes before the localStorage keys that hold this region's own shops: all maps share one site. */
  storage: string;
  /** Reads well after "in" and "outside" */
  name(): string;
  title(): string;
  heading(): string;
  state: string;
  /** Added to a Google Maps search */
  hint: string;
  /** Where the map opens: [west, south], [east, north] */
  view: [[number, number], [number, number]];
  /** Imported places outside this box are left out. Same box as in server/regions.py */
  area: { south: number; north: number; west: number; east: number };
  zipsUrl: string;
  placesUrl: string;
  landmarks: {
    known: Partial<Record<Spot, Landmark[]>>;
    /** Still in the map data although they are gone */
    gone: string[];
    chains: string[];
    townLibraries: string[];
  };
  /** Office buildings with a code or nickname, by company */
  offices: Record<string, OfficeRow[]>;
  /** Chinese violation titles by item number, for counties with a fixed list of their own */
  titles: Record<string, string>;
  /** What a search covers: "six counties" */
  covered(): string;
  /** Whom a search asks: "the six county sites" */
  sites(): string;
  /** The county's own page of closures and reasons, when its data leaves some out. We only link to it. */
  closures: string;
  /** Search found no registration */
  nothingFound(): string;
  /** Saved places without a registration of the same name */
  unregistered(): string;
}
