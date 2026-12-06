import { Component, ElementRef, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClickOutsideDirective } from './click-outside.directive';

@Component({
  standalone: true,
  imports: [ClickOutsideDirective],
  template: `
    <div #box appClickOutside (appClickOutside)="hits = hits + 1">
      <button #inside>inside</button>
    </div>
    <span #outside>outside</span>
  `,
})
class HostComponent {
  hits = 0;
  @ViewChild('box') box!: ElementRef<HTMLElement>;
  @ViewChild('inside') inside!: ElementRef<HTMLElement>;
  @ViewChild('outside') outside!: ElementRef<HTMLElement>;
}

describe('ClickOutsideDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const press = (el: Element): void => {
    el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('counts a press that lands outside the host', () => {
    press(host.outside.nativeElement);
    expect(host.hits).toBe(1);
  });

  it('ignores a press on the host itself and on its children', () => {
    press(host.box.nativeElement);
    press(host.inside.nativeElement);
    expect(host.hits).toBe(0);
  });

  it('stops listening once the directive is destroyed', () => {
    fixture.destroy();
    // A leaked document listener would still increment on the next press.
    const before = host.hits;
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(host.hits).toBe(before);
  });
});
