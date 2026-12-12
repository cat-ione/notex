import { describe, expect, it } from 'vitest';
import { authorYear, citeLabel, describeSource, formatSource, parseBib, people, plain } from './bib';

const R = String.raw;
const BIB = R`
% my sources
@string{mgh = "McGraw-Hill"}
@comment{ not an entry @book{fake, title = {no}} }
@Book{rudin,
  author    = {Rudin, Walter},
  title     = {Principles of Mathematical Analysis},
  publisher = mgh,
  edition   = 3,
  year      = 1976,
}
@article{erdos,
  author  = "Paul Erd{\H{o}}s and Alfr{\'e}d R{\'e}nyi",
  title   = {On the evolution of random graphs},
  journal = {Publ. Math. Inst. Hung. Acad. Sci.},
  volume  = {5},
  pages   = {17--61},
  year    = {1960},
  doi     = {10.1515/9781400841356.38}
}
@inproceedings{knuth, author = {Donald E. Knuth and Leslie Lamport and Edsger W. Dijkstra}, title = {A {TeX} paper}, booktitle = {Proc. of Things}, year = 1990}
@book{rudin, author = {Walter Rudin}, title = {Real and Complex Analysis}, year = 1987}
`;

describe('reading a .bib file', () => {
  const all = parseBib(BIB);

  it('reads each entry, its type, key and fields, skipping comments; one written twice, the later wins', () => {
    expect(all.map((s) => `${s.type}:${s.key}`)).toEqual(['book:rudin', 'article:erdos', 'inproceedings:knuth']);
    expect(all[0].fields.title).toBe('Real and Complex Analysis');
  });

  it('fills in @string abbreviations and reads bare numbers', () => {
    const [s] = parseBib(R`@string{mgh = "McGraw-Hill"} @book{a, publisher = mgh # { Education}, year = 1976}`);
    expect(s.fields).toEqual({ publisher: 'McGraw-Hill Education', year: '1976' });
  });

  it('makes LaTeX in a field plain text', () => {
    expect(plain(R`Erd{\H{o}}s and R{\'e}nyi`)).toBe('Erdős and Rényi');
    expect(plain(R`G\"{o}del, \v{C}ech, Stra\ss e`)).toBe('Gödel, Čech, Straße');
    expect(plain(R`pages 17--61 --- a {TeX} \& {\LaTeX} paper`)).toBe(R`pages 17–61 — a TeX & \LaTeX paper`);
    expect(plain(R`see \url{https://x.org}`)).toBe('see https://x.org');
  });

  it('reads people as first and last names, with "Last, First" and von', () => {
    expect(people('Rudin, Walter and John von Neumann and Ada Lovelace')).toEqual([
      { first: 'Walter', last: 'Rudin' },
      { first: 'John', last: 'von Neumann' },
      { first: 'Ada', last: 'Lovelace' },
    ]);
  });
});

describe('a source written out', () => {
  const [rudin, erdos, knuth] = parseBib(BIB.replace(/@book\{rudin, author = \{Walter Rudin\}.*\n/, ''));

  it('a book: its title in italics, the publisher, edition and year', () => {
    expect(formatSource(rudin)).toBe('W. Rudin. *Principles of Mathematical Analysis*. McGraw-Hill, 3rd ed., 1976.');
  });

  it('an article: its title in quotes, the journal, volume and pages, and a link from its DOI', () => {
    expect(formatSource(erdos)).toBe('P. Erdős and A. Rényi. “On the evolution of random graphs”. *Publ. Math. Inst. Hung. Acad. Sci.* 5, 17–61, 1960. https://doi.org/10.1515/9781400841356.38');
  });

  it('a paper in proceedings, with three authors', () => {
    expect(formatSource(knuth)).toBe('D. E. Knuth, L. Lamport and E. W. Dijkstra. “A TeX paper”. In *Proc. of Things*, 1990.');
    expect(describeSource(knuth)).toBe('Knuth et al. 1990, A TeX paper');
    expect(describeSource(rudin)).toBe('Rudin 1976, Principles of Mathematical Analysis');
  });
});

describe('authorYear', () => {
  it('reads the first author’s surname and the year from a source as written out', () => {
    expect(authorYear('W. Rudin, Principles of Mathematical Analysis, McGraw-Hill, 1976')).toBe('Rudin 1976');
    expect(authorYear('Rudin, W. Principles of Mathematical Analysis. 1976.')).toBe('Rudin 1976');
    expect(authorYear('P. Erdős and A. Rényi. “On random graphs I.” Publ. Math. Debrecen 6, 1959')).toBe('Erdős et al. 1959');
    expect(authorYear('J.-P. Serre, *A Course in Arithmetic*, Springer, 1973')).toBe('Serre 1973');
  });
  it('has nothing to go by without a year', () => {
    expect(authorYear('Lecture handout, week 3')).toBe(null);
  });
});

describe('a source written out in APA’s and Chicago’s styles', () => {
  const [rudin, erdos, knuth] = parseBib(BIB.replace(/@book\{rudin, author = \{Walter Rudin\}.*\n/, ''));

  it('APA: surnames and initials, the year in brackets, a book’s title and a journal and volume in italics', () => {
    expect(formatSource(rudin, 'apa')).toBe('Rudin, W. (1976). *Principles of Mathematical Analysis* (3rd ed.). McGraw-Hill.');
    expect(formatSource(erdos, 'apa')).toBe('Erdős, P., & Rényi, A. (1960). On the evolution of random graphs. *Publ. Math. Inst. Hung. Acad. Sci.*, *5*, 17–61. https://doi.org/10.1515/9781400841356.38');
    expect(formatSource(knuth, 'apa')).toBe('Knuth, D. E., Lamport, L., & Dijkstra, E. W. (1990). A TeX paper. In *Proc. of Things*.');
  });

  it('Chicago: the first author surname first, the year after the names, an article’s title in quotes', () => {
    expect(formatSource(rudin, 'chicago')).toBe('Rudin, Walter. 1976. *Principles of Mathematical Analysis*. 3rd ed. McGraw-Hill.');
    expect(formatSource(erdos, 'chicago')).toBe('Erdős, Paul, and Alfréd Rényi. 1960. “On the evolution of random graphs.” *Publ. Math. Inst. Hung. Acad. Sci.* 5: 17–61. https://doi.org/10.1515/9781400841356.38.');
  });

  it('cites by author and year in each style, and reads the author and year back from APA’s and Chicago’s forms', () => {
    expect([citeLabel(rudin), citeLabel(rudin, 'apa'), citeLabel(erdos), citeLabel(erdos, 'apa'), citeLabel(erdos, 'chicago'), citeLabel(knuth, 'apa')]).toEqual([
      'Rudin 1976', 'Rudin, 1976', 'Erdős et al. 1960', 'Erdős & Rényi, 1960', 'Erdős and Rényi 1960', 'Knuth et al., 1990',
    ]);
    expect(authorYear(formatSource(erdos, 'apa'))).toBe('Erdős et al. 1960');
    expect(authorYear(formatSource(erdos, 'chicago'))).toBe('Erdős et al. 1960');
    expect(authorYear(formatSource(rudin, 'chicago'))).toBe('Rudin 1976');
  });
});
