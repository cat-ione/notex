// The little of nspell (a Hunspell-style spell checker) that spell.worker.ts uses.
declare module 'nspell' {
  type Speller = {
    correct(word: string): boolean;
    suggest(word: string): string[];
    add(word: string, model?: string): Speller;
  };
  export default function nspell(aff: string | Uint8Array, dic?: string | Uint8Array): Speller;
}
