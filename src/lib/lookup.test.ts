import { describe, expect, it } from 'vitest';
import { fromCrossref, fromOpenLibrary, fromPubmed, idOf, keyFor, lookUp, LOOKUP } from './lookup';
import { formatSource } from './bib';

describe('a source looked up by its id', () => {
  it('tells a DOI, an ISBN and a PubMed id apart, as typed or as an address', () => {
    expect(idOf('10.1515/9781400841356.38')).toEqual({ kind: 'doi', id: '10.1515/9781400841356.38' });
    expect(idOf('https://doi.org/10.1000/xyz123')).toEqual({ kind: 'doi', id: '10.1000/xyz123' });
    expect(idOf('doi: 10.1000/ABC')).toEqual({ kind: 'doi', id: '10.1000/ABC' });
    expect(idOf('978-0-07-054235-8')).toEqual({ kind: 'isbn', id: '9780070542358' });
    expect(idOf('ISBN 0-07-054235-X')).toEqual({ kind: 'isbn', id: '007054235X' });
    expect(idOf('PMID: 31452104')).toEqual({ kind: 'pmid', id: '31452104' });
    expect(idOf('https://pubmed.ncbi.nlm.nih.gov/31452104/')).toEqual({ kind: 'pmid', id: '31452104' });
    // (a wrong check digit: no ISBN)
    expect(idOf('978-0-07-054235-9')).toBeNull();
    expect(idOf('rudin')).toBeNull();
  });

  it('makes a key from the first author and year, with a letter after it when it’s taken', () => {
    expect(keyFor({ author: 'Erdős, Paul and Rényi, Alfréd', year: '1960' }, () => false)).toBe('erdos1960');
    expect(keyFor({ author: 'Walter Rudin', year: '1976' }, (k) => k === 'rudin1976')).toBe('rudin1976a');
  });

  it('reads a Crossref work: its authors, journal, volume, pages and DOI', () => {
    const s = fromCrossref({
      type: 'journal-article', title: ['On the <i>evolution</i> of random graphs'], author: [{ given: 'Paul', family: 'Erdős' }, { given: 'Alfréd', family: 'Rényi' }],
      'container-title': ['Publ. Math. Inst. Hung. Acad. Sci.'], volume: '5', page: '17-61', issued: { 'date-parts': [[1960]] }, DOI: '10.1515/9781400841356.38', publisher: 'De Gruyter',
    });
    expect(s).toEqual({ type: 'article', fields: { author: 'Erdős, Paul and Rényi, Alfréd', title: 'On the evolution of random graphs', journal: 'Publ. Math. Inst. Hung. Acad. Sci.', volume: '5', pages: '17-61', year: '1960', doi: '10.1515/9781400841356.38' } });
  });

  it('reads an Open Library book and a PubMed article', () => {
    const book = fromOpenLibrary({ title: 'Principles of mathematical analysis', authors: [{ name: 'Walter Rudin' }], publishers: [{ name: 'McGraw-Hill' }], publish_places: [{ name: 'New York' }], publish_date: '1976' }, '9780070542358');
    expect(formatSource({ ...book, key: 'rudin1976' })).toBe('W. Rudin. *Principles of mathematical analysis*. McGraw-Hill, 1976.');
    const art = fromPubmed({ title: 'A study of things.', authors: [{ name: 'Smith JA', authtype: 'Author' }, { name: 'Lee K', authtype: 'Author' }], fulljournalname: 'Nature', volume: '501', issue: '7', pages: '1-9', pubdate: '2019 Aug 26', articleids: [{ idtype: 'doi', value: '10.1/x' }] }, '31452104');
    expect(art.fields).toEqual({ author: 'Smith, J. A. and Lee, K.', title: 'A study of things', journal: 'Nature', volume: '501', number: '7', pages: '1-9', year: '2019', doi: '10.1/x', pmid: '31452104' });
  });

  it('looks it up at the right address, and says plainly when there’s nothing there', async () => {
    const asked: string[] = [];
    const get = (async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify({ message: { type: 'book', title: ['Principles of Mathematical Analysis'], author: [{ given: 'Walter', family: 'Rudin' }], issued: { 'date-parts': [[1976]] }, publisher: 'McGraw-Hill' } }), { status: 200 });
    }) as typeof fetch;
    const s = await lookUp('10.1000/rudin', () => false, get);
    expect(asked).toEqual([LOOKUP.doi('10.1000/rudin')]);
    expect(s.key).toBe('rudin1976');
    expect(s.fields.publisher).toBe('McGraw-Hill');
    const none = (async () => new Response('{}', { status: 404 })) as typeof fetch;
    await expect(lookUp('9780070542358', () => false, none)).rejects.toThrow('no book with that ISBN found');
    await expect(lookUp('nonsense', () => false, none)).rejects.toThrow('isn’t a DOI');
  });
});
