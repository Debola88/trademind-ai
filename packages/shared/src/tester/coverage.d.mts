export type MarketResult = { market: string; avgR: number | null; trades: number };
export type TestCoverage = { tested: string[]; untested: string[]; losing: string[]; thin: string[] };
export declare function testCoverage(byMarket: MarketResult[] | null | undefined, instruments: string[]): TestCoverage;
export declare function describeCoverage(coverage: TestCoverage, options: { passed: boolean | null }): string;
