import { Component, DestroyRef, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { searchTermFromUrl } from './deep-link';

/**
 * Stands in for the real `ActivatedRoute`, whose `queryParamMap` is a
 * `BehaviorSubject`: the parameters of the navigation that instantiated the
 * page are already there when the page subscribes.
 */
class FakeActivatedRoute {
  readonly queryParamMap: BehaviorSubject<ParamMap>;

  constructor(query: Record<string, string> = {}) {
    this.queryParamMap = new BehaviorSubject(convertToParamMap(query));
  }

  push(query: Record<string, string>): void {
    this.queryParamMap.next(convertToParamMap(query));
  }
}

@Component({ selector: 'x-host', standalone: true, template: '' })
class HostComponent {
  // The provider below hands it a `FakeActivatedRoute`; the helper only ever
  // touches `queryParamMap`, which is what the fake really carries.
  private readonly route = inject(ActivatedRoute);

  readonly terms: string[] = [];

  constructor() {
    // The component injects `DestroyRef` exactly as a page does, so the last
    // test proves the helper's own teardown rather than a manual unsubscribe.
    const destroyRef = inject(DestroyRef);
    searchTermFromUrl(this.route, destroyRef).subscribe((term) => this.terms.push(term));
  }
}

describe('searchTermFromUrl', () => {
  it('hands the page the ?q= it was opened with, on subscription', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: ActivatedRoute, useValue: new FakeActivatedRoute({ q: 'EXR-SRM-008' }) }],
    });
    const host = TestBed.createComponent(HostComponent).componentInstance;

    // The whole point: the term is known before the page's first request goes
    // out, so a deep link never loads an unfiltered page and then corrects it.
    expect(host.terms).toEqual(['EXR-SRM-008']);
  });

  it('reads a URL without q as an empty term, which is a real answer', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: ActivatedRoute, useValue: new FakeActivatedRoute({ page: '2' }) }],
    });
    const host = TestBed.createComponent(HostComponent).componentInstance;

    expect(host.terms).toEqual(['']);
  });

  it('follows later navigations but ignores unchanged terms', () => {
    const route = new FakeActivatedRoute({ q: 'vitamin' });
    TestBed.configureTestingModule({ providers: [{ provide: ActivatedRoute, useValue: route }] });
    const host = TestBed.createComponent(HostComponent).componentInstance;

    route.push({ q: 'vitamin', page: '2' }); // the header searched for the same word
    route.push({ q: 'cream' });
    route.push({ q: 'cream' });

    expect(host.terms).toEqual(['vitamin', 'cream']);
  });

  it('stops when the page is destroyed, so a dead filter cannot reload a table', () => {
    const route = new FakeActivatedRoute({ q: 'vitamin' });
    TestBed.configureTestingModule({ providers: [{ provide: ActivatedRoute, useValue: route }] });
    const fixture = TestBed.createComponent(HostComponent);
    const host = fixture.componentInstance;

    fixture.destroy();
    route.push({ q: 'cream' });

    expect(host.terms).toEqual(['vitamin']);
  });
});
