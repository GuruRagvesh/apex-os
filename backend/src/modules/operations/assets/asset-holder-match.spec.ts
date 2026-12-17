import { holderResolver } from './asset-holder-match';

const people = [
  { id: 'a', name: 'Tejas Goswami' },
  { id: 'b', name: 'Tejas Kadam' },
  { id: 'c', name: 'Aniket Phapale' },
  { id: 'd', name: 'Payal' },
];

describe('matching a sheet name to an Apex account', () => {
  const resolve = holderResolver(people, []);

  it('a first name that fits two people is unclear and never linked', () => {
    expect(resolve('Tejas')).toEqual({ userId: null, how: 'ambiguous' });
  });

  it('a slightly misspelt surname is not linked to the nearest person', () => {
    expect(resolve('Aniket Phapley')).toEqual({ userId: null, how: 'not-in-apex' });
  });

  it('exact names still link', () => {
    expect(resolve('Aniket Phapale')).toEqual({ userId: 'c', how: 'name' });
    expect(resolve('Payal')).toEqual({ userId: 'd', how: 'name' });
  });
});
