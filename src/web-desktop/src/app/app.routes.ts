import { Routes } from '@angular/router';
import { BrowserWorkspaceComponent } from './features/browser-workspace/browser-workspace.component';
import { DiagnosticsComponent } from './features/diagnostics/diagnostics.component';
import { GlossaryComponent } from './features/glossary/glossary.component';
import { HomeHubComponent } from './features/home/home-hub.component';
import { LibraryComponent } from './features/library/library.component';
import { QueueComponent } from './features/queue/queue.component';
import { TranslateStudioComponent } from './features/reader/translate-studio.component';
import { ScreenTranslatorComponent } from './features/screen-translator/screen-translator.component';
import { SettingsComponent } from './features/settings/settings.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'home' },
  { path: 'home', component: HomeHubComponent, title: 'Wbtoon • Görev Merkezi' },
  { path: 'studio', component: TranslateStudioComponent, title: 'Wbtoon • Çeviri Stüdyosu' },
  { path: 'browser', component: BrowserWorkspaceComponent, title: 'Wbtoon • Tarayıcı & Yakalama' },
  { path: 'library', component: LibraryComponent, title: 'Wbtoon • Kütüphane' },
  { path: 'reader/:chapterId', component: LibraryComponent, title: 'Wbtoon • Okuyucu' },
  { path: 'glossary', component: GlossaryComponent, title: 'Wbtoon • Sözlük & Depolama' },
  { path: 'queue', component: QueueComponent, title: 'Wbtoon • Kuyruk & İşler' },
  { path: 'screen-translate', component: ScreenTranslatorComponent, title: 'Wbtoon • Ekran Çevirici' },
  { path: 'settings', component: SettingsComponent, title: 'Wbtoon • AI & Proxy Ayarları' },
  { path: 'diagnostics', component: DiagnosticsComponent, title: 'Wbtoon • DB Log & Trace' },
  { path: '**', redirectTo: 'home' },
];
