import type { DataSource, ProviderId } from '../types/trading';
import { binanceDataSource } from './binanceApi';
import { derivDataSource } from './derivApi';

export function getDataSource(provider: ProviderId): DataSource {
  return provider === 'binance' ? binanceDataSource : derivDataSource;
}
