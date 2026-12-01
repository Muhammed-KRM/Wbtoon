import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { NavigationFlowService } from './core/services/navigation-flow.service';
import { ThemeService } from './core/services/theme.service';
import { BrowserWorkspaceComponent } from './features/browser-workspace/browser-workspace.component';
import { HomeHubComponent } from './features/home/home-hub.component';

describe('App', () => {
  beforeEach(async () => {
    try {
      globalThis.localStorage?.removeItem('wbtoon.theme');
    } catch {
      // Ignore storage access errors in test sandbox
    }
    await TestBed.configureTestingModule({
      imports: [App, BrowserWorkspaceComponent, HomeHubComponent],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('should create the app and default to retro dark mode with toggle', () => {
    const fixture = TestBed.createComponent(App);
    const themeService = TestBed.inject(ThemeService);
    fixture.detectChanges();

    expect(fixture.componentInstance).toBeTruthy();
    expect(themeService.theme()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    themeService.toggleTheme();
    expect(themeService.theme()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('should render clear primary rail + expandable tools menu with valid icons', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('h1')?.textContent).toContain('Wbtoon AI Studio');
    expect(compiled.textContent).toContain('BAŞLA');
    expect(compiled.textContent).toContain('ÇEVİR');
    expect(compiled.textContent).toContain('SİTEDEN');
    expect(compiled.textContent).toContain('OKU');
    expect(compiled.textContent).toContain('ARAÇ');

    // Open desktop/tools zone and assert glossary icon uses fixed ri-book-marked-line
    fixture.componentInstance.toggleTools();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('SÖZLÜK');
    expect(compiled.textContent).toContain('KUYRUK');
    expect(compiled.textContent).toContain('EKRAN');
    expect(compiled.textContent).toContain('AYAR');
    expect(compiled.textContent).toContain('LOG');
    expect(compiled.querySelector('.ri-book-marked-line')).not.toBeNull();
    expect(compiled.querySelector('.ri-screenshot-2-line')).not.toBeNull();
    expect(compiled.querySelector('.ri-book-mark-line')).toBeNull();
  });

  it('should render directly actionable HomeHub tabs and navigate back cleanly', async () => {
    const router = TestBed.inject(Router);
    const navFlow = TestBed.inject(NavigationFlowService);
    const appFixture = TestBed.createComponent(App);
    appFixture.detectChanges();

    await router.navigateByUrl('/home');
    await router.navigateByUrl('/studio');
    appFixture.detectChanges();
    expect(navFlow.canGoBack()).toBe(true);

    navFlow.goBack();
    await new Promise((r) => setTimeout(r, 20));
    expect(navFlow.currentUrl()).toBe('/home');

    const homeFixture = TestBed.createComponent(HomeHubComponent);
    homeFixture.detectChanges();
    const html = (homeFixture.nativeElement as HTMLElement).textContent ?? '';
    expect(html).toContain('NE YAPMAK İSTİYORSUN?');
    expect(html).toContain('ELİMDE SAYFA VAR');
    expect(html).toContain('SİTEDEN BÖLÜM ÇEK');
    expect(html).toContain('TÜRKÇEYE ÇEVİR VE HEMEN OKU');
  });

  it('should default desktop browser workspace to Google and halt on CAPTCHA guard', () => {
    const fixture = TestBed.createComponent(BrowserWorkspaceComponent);
    const comp = fixture.componentInstance;
    expect(comp.targetUrl).toBe('https://www.google.com');
    comp.reportSafetyBlocked('cf-turnstile detected');
    expect(comp.safetyAlert()).toContain('cf-turnstile');
  });
});
