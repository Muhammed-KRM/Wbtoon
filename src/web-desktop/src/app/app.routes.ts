import { Routes } from '@angular/router';
import { DiagnosticsComponent } from './features/diagnostics/diagnostics.component';
import { LibraryComponent } from './features/library/library.component';
import { TranslateStudioComponent } from './features/reader/translate-studio.component';
import { SettingsComponent } from './features/settings/settings.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'studio' },
  { path: 'studio', component: TranslateStudioComponent, title: 'Wbtoon • Çeviri Stüdyosu' },
  { path: 'library', component: LibraryComponent, title: 'Wbtoon • Kütüphane' },
  { path: 'reader/:chapterId', component: LibraryComponent, title: 'Wbtoon • Okuyucu' },
  { path: 'settings', component: SettingsComponent, title: 'Wbtoon • AI & Proxy Ayarları' },
  { path: 'diagnostics', component: DiagnosticsComponent, title: 'Wbtoon • DB Log & Trace' },
  { path: '**', redirectTo: 'studio' },
];
