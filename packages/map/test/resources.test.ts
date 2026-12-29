import { expect, it } from 'vitest';
import { byKind, detailsOf, linkOf } from '../src/resources.tsx';

const NOTHING = {
  ...{ authors: null, publisher: null, year: null, minutes: null, language: null },
  ...{ url: null, doi: null, isbn: null, licence: null, from: null, to: null },
};
const resource = (kind: 'VIDEO' | 'ARTICLE' | 'MONOGRAPH' | 'RECONSTRUCTION', title: string) => ({
  ...{ ...NOTHING, kind, title, slug: title },
});

it('has a section for each kind that there is, in the order in which they came', () => {
  const found = byKind([
    resource('RECONSTRUCTION', 'Foro'),
    resource('VIDEO', 'B'),
    resource('VIDEO', 'A'),
  ]);
  expect(found.map(({ title }) => title)).toEqual(['Vídeos', 'Reconstrucción 3D']);
  expect(found[0]?.resources.map(({ title }) => title)).toEqual(['B', 'A']);
});

it('leads to the page of a resource, or to the one of its DOI', () => {
  expect(linkOf({ url: 'https://a.es/', doi: '10.1000/182' })).toBe('https://a.es/');
  expect(linkOf({ url: null, doi: '10.1002/(sici)1<1::aid>3.0' })).toBe(
    'https://doi.org/10.1002/(sici)1%3C1%3A%3Aaid%3E3.0',
  );
  expect(linkOf({ url: null, doi: null })).toBeNull();
});

it('says only what is known of a resource', () => {
  expect(detailsOf(resource('MONOGRAPH', 'SPQR'))).toBe('');
  const video = { ...resource('VIDEO', 'Roma'), publisher: 'Canal', minutes: 95, language: 'es' };
  expect(detailsOf(video)).toBe('Canal · 1 h 35 min');
  const article = { ...resource('ARTICLE', 'Rome'), authors: 'M. Beard', year: 2015 };
  expect(detailsOf({ ...article, language: 'en', from: -26, to: 14 })).toBe(
    'M. Beard · 2015 · inglés · Trata de 27 a. C. – 14 d. C.',
  );
});
