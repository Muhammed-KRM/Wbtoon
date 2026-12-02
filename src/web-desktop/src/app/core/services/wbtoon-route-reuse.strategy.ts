import { ActivatedRouteSnapshot, DetachedRouteHandle, RouteReuseStrategy } from '@angular/router';

const REUSABLE_PATHS = new Set([
  'home',
  'studio',
  'browser',
  'library',
  'glossary',
  'queue',
  'screen-translate',
  'settings',
  'diagnostics',
]);

/**
 * Keeps primary workspace tabs alive in memory across sidebar/bottom-nav transitions
 * so users never lose their active browser session, scroll position, or form state.
 */
export class WbtoonRouteReuseStrategy implements RouteReuseStrategy {
  private readonly storedHandles = new Map<string, DetachedRouteHandle>();

  shouldDetach(route: ActivatedRouteSnapshot): boolean {
    const path = route.routeConfig?.path ?? '';
    return REUSABLE_PATHS.has(path);
  }

  store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    const path = route.routeConfig?.path ?? '';
    if (!REUSABLE_PATHS.has(path)) return;
    if (handle) {
      this.storedHandles.set(path, handle);
    } else {
      this.storedHandles.delete(path);
    }
  }

  shouldAttach(route: ActivatedRouteSnapshot): boolean {
    const path = route.routeConfig?.path ?? '';
    return REUSABLE_PATHS.has(path) && this.storedHandles.has(path);
  }

  retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    const path = route.routeConfig?.path ?? '';
    return REUSABLE_PATHS.has(path) ? (this.storedHandles.get(path) ?? null) : null;
  }

  shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
    return future.routeConfig === curr.routeConfig;
  }
}
