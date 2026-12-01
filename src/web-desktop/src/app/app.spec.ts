import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { NavigationFlowService } from './core/services/navigation-flow.service';
import { BrowserWorkspaceComponent } from './features/browser-workspace/browser-workspace.component';
import { HomeHubComponent } from './features/home/home-hub.component';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App, BrowserWorkspaceComponent, HomeHubComponent],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render square icon rail with hover tooltips and status bar hints', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Wbtoon AI Studio');
    expect(compiled.textContent).toContain('Çeviri Stüdyosu');
    expect(compiled.textContent).toContain('Tarayıcı & Yakalama');
    expect(compiled.textContent).toContain('Kütüphane');
    expect(compiled.textContent).toContain('Sözlük & Depolama');
    expect(compiled.textContent).toContain('Kuyruk & İşler');
    expect(compiled.textContent).toContain('AI & Proxy Ayarları');
    expect(compiled.textContent).toContain('DB Log & Trace');

    const tipCells = compiled.querySelectorAll('.rail-cell[data-tip]');
    expect(tipCells.length).toBeGreaterThanOrEqual(8);
  });

  it('should render task-centered HomeHub onboarding and navigate back cleanly', async () => {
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
    expect(html).toContain('SAYFA / BÖLÜM DOSYASI ÇEVİR');
    expect(html).toContain('WEBTOON SİTESİNDEN YAKALA');
  });

  it('should default desktop browser workspace to Google and halt on CAPTCHA guard', () => {
    const fixture = TestBed.createComponent(BrowserWorkspaceComponent);
    const comp = fixture.componentInstance;
    expect(comp.targetUrl).toBe('https://www.google.com');
    comp.reportSafetyBlocked('cf-turnstile detected');
    expect(comp.safetyAlert()).toContain('cf-turnstile');
  });
});
