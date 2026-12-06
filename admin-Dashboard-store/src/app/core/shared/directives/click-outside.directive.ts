import { Directive, ElementRef, EventEmitter, NgZone, OnDestroy, Output, inject } from '@angular/core';

/**
 * Fires when a pointer press lands outside the host element.
 *
 * The header keeps two popovers open — the bell inbox and the search results —
 * and both are dismissal-by-click-outside, so the rule lives here once instead
 * of in each component. The listener is attached through `NgZone.runOutsideAngular`
 * and removed on destroy: a global `click` handler left behind after the layout
 * is torn down (logout) fires into a dead component.
 */
@Directive({
  selector: '[appClickOutside]',
  standalone: true,
})
export class ClickOutsideDirective implements OnDestroy {
  private readonly elementRef = inject(ElementRef);
  private readonly ngZone = inject(NgZone);

  @Output() readonly appClickOutside = new EventEmitter<MouseEvent>();

  private listener?: (event: MouseEvent) => void;

  constructor() {
    this.ngZone.runOutsideAngular(() => {
      this.listener = (event: MouseEvent) => {
        const target = event.target as Node | null;
        const host = this.elementRef.nativeElement as HTMLElement;
        if (!target || host === target || host.contains(target)) return;
        // Back in the zone so the signal write that closes the panel is detected.
        this.ngZone.run(() => this.appClickOutside.emit(event));
      };
      document.addEventListener('pointerdown', this.listener, true);
    });
  }

  ngOnDestroy(): void {
    if (this.listener) document.removeEventListener('pointerdown', this.listener, true);
    this.listener = undefined;
  }
}
