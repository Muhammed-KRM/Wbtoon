import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { JobProgressEvent } from '../models/wbtoon.models';
import { ApiClientService } from './api-client.service';

export type SignalRState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

@Injectable({ providedIn: 'root' })
export class SignalrService implements OnDestroy {
  private readonly apiClient = inject(ApiClientService);
  private connection: signalR.HubConnection | null = null;
  private activeHubOrigin = '';

  readonly connectionState = signal<SignalRState>('disconnected');
  readonly latestProgress = signal<JobProgressEvent | null>(null);
  readonly progressEvents = signal<JobProgressEvent[]>([]);

  async ensureConnected(): Promise<void> {
    const origin = this.apiClient.apiOrigin();
    if (this.connection && this.activeHubOrigin === origin) {
      if (this.connection.state === signalR.HubConnectionState.Connected) {
        this.connectionState.set('connected');
        return;
      }
      if (this.connection.state === signalR.HubConnectionState.Disconnected) {
        this.connectionState.set('connecting');
        await this.connection.start();
        this.connectionState.set('connected');
        return;
      }
      return;
    }

    await this.stop();
    this.activeHubOrigin = origin;
    this.connectionState.set('connecting');

    const conn = new signalR.HubConnectionBuilder()
      .withUrl(`${origin}/hubs/pipeline`)
      .withAutomaticReconnect([0, 1500, 3000, 5000])
      .configureLogging(signalR.LogLevel.Warning)
      .build();

    conn.on('JobProgressUpdated', (jobId: string, stage: string, percent: number, message: string) => {
      const event: JobProgressEvent = {
        jobId,
        stage,
        percent,
        message,
        receivedAt: new Date().toISOString(),
      };
      this.latestProgress.set(event);
      this.progressEvents.update((prev) => [event, ...prev].slice(0, 40));
    });

    conn.onreconnecting(() => this.connectionState.set('reconnecting'));
    conn.onreconnected(() => this.connectionState.set('connected'));
    conn.onclose(() => this.connectionState.set('disconnected'));

    this.connection = conn;
    await conn.start();
    this.connectionState.set('connected');
  }

  async joinJobGroup(jobId: string): Promise<void> {
    if (!jobId) {
      return;
    }
    await this.ensureConnected();
    if (this.connection?.state === signalR.HubConnectionState.Connected) {
      await this.connection.invoke('JoinJobGroup', jobId);
    }
  }

  clearProgress(): void {
    this.latestProgress.set(null);
    this.progressEvents.set([]);
  }

  async stop(): Promise<void> {
    if (this.connection) {
      try {
        await this.connection.stop();
      } catch {
        // Connection teardown failures are non-fatal on reconnect/destroy.
      }
      this.connection = null;
    }
    this.connectionState.set('disconnected');
  }

  ngOnDestroy(): void {
    void this.stop();
  }
}
