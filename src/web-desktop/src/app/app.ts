import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiClientService } from './core/services/api-client.service';

@Component({
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnInit {
  readonly apiClient = inject(ApiClientService);
  readonly title = signal('Wbtoon AI Studio');
  readonly apiOnline = signal<boolean | null>(null);

  ngOnInit(): void {
    void this.pingBackend();
  }

  async pingBackend(): Promise<void> {
    try {
      const res = await firstValueFrom(this.apiClient.checkHealth());
      this.apiOnline.set(res.status === 'ok');
    } catch {
      this.apiOnline.set(false);
    }
  }
}
