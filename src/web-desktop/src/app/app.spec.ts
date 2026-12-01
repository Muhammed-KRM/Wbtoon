import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { BrowserWorkspaceComponent } from './features/browser-workspace/browser-workspace.component';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App, BrowserWorkspaceComponent],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render navigation and Wbtoon AI Studio title', async () => {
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
  });

  it('should default desktop browser workspace to Google and halt on CAPTCHA guard', () => {
    const fixture = TestBed.createComponent(BrowserWorkspaceComponent);
    const comp = fixture.componentInstance;
    expect(comp.targetUrl).toBe('https://www.google.com');
    comp.reportSafetyBlocked('cf-turnstile detected');
    expect(comp.safetyAlert()).toContain('cf-turnstile');
  });
});
