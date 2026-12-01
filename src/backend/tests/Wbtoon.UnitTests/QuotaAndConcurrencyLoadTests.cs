using System.Collections.Concurrent;
using Wbtoon.Application.Interfaces;
using Wbtoon.Infrastructure.Services;

namespace Wbtoon.UnitTests;

public sealed class QuotaAndConcurrencyLoadTests
{
    [Fact]
    public async Task Concurrent25Users_ZeroCreditOnCacheHit_AndAtomicBalanceAccounting()
    {
        var store = new ThreadSafeInMemoryCreditStore(defaultBalance: 100);
        var tracer = new NoopLoadTracer();
        var ledger = new CreditLedgerService(store, tracer);

        // 25 distinct users run concurrently; 20 hit ImageHashCache (0 cost), 5 run fresh 4-page batch (50% = 2 credits)
        var users = Enumerable.Range(0, 25).Select(_ => Guid.NewGuid()).ToList();
        var tasks = users.Select((userId, idx) => Task.Run(async () =>
        {
            var isCacheHit = idx >= 5;
            var res = await ledger.ChargeTranslationAsync(userId, pageCount: 4, cacheHit: isCacheHit, isBatchDiscount: true, Guid.NewGuid());
            Assert.True(res.Allowed);
            Assert.Equal(isCacheHit ? 0 : 2, res.CreditsCharged);
            Assert.Equal(isCacheHit ? 100 : 98, res.RemainingBalance);
        })).ToArray();

        await Task.WhenAll(tasks);

        var summaryQuota = await ledger.GetQuotaAsync(users[0]);
        Assert.Equal(98, summaryQuota.CreditBalance);
        Assert.Equal(80, summaryQuota.CacheSavedCredits); // 20 users * 4 cached pages = 80 credits saved
        Assert.Equal(10, summaryQuota.TotalChargedCredits); // 5 fresh users * 2 credits = 10
    }

    [Fact]
    public async Task SameUserConcurrentDebits_NeverProduceNegativeBalance()
    {
        var store = new ThreadSafeInMemoryCreditStore(defaultBalance: 10);
        var ledger = new CreditLedgerService(store, new NoopLoadTracer());
        var singleUser = Guid.NewGuid();

        var results = await Task.WhenAll(
            Enumerable.Range(0, 10).Select(_ =>
                ledger.ChargeTranslationAsync(singleUser, pageCount: 3, cacheHit: false, isBatchDiscount: false, Guid.NewGuid())));

        var allowed = results.Count(r => r.Allowed);
        var denied = results.Count(r => !r.Allowed);
        Assert.Equal(3, allowed); // 3 * 3 = 9 <= 10
        Assert.Equal(7, denied);
        var finalQuota = await ledger.GetQuotaAsync(singleUser);
        Assert.Equal(1, finalQuota.CreditBalance);
    }

    private sealed class ThreadSafeInMemoryCreditStore(int defaultBalance) : ICreditLedgerStore
    {
        private readonly ConcurrentDictionary<Guid, int> _balances = new();

        public Task<int> GetOrCreateBalanceAsync(Guid userId, int defaultCredits = 1000, CancellationToken ct = default) =>
            Task.FromResult(_balances.GetOrAdd(userId, defaultBalance));

        public Task<(bool Success, int RemainingBalance)> TryDebitAsync(Guid userId, int amount, CancellationToken ct = default)
        {
            lock (_balances)
            {
                var cur = _balances.GetOrAdd(userId, defaultBalance);
                if (cur < amount) return Task.FromResult((false, cur));
                _balances[userId] = cur - amount;
                return Task.FromResult((true, cur - amount));
            }
        }

        public Task<int> AddCreditsAsync(Guid userId, int amount, CancellationToken ct = default)
        {
            lock (_balances)
            {
                var next = _balances.GetOrAdd(userId, defaultBalance) + amount;
                _balances[userId] = next;
                return Task.FromResult(next);
            }
        }
    }

    private sealed class NoopLoadTracer : IDiagnosticTracer
    {
        public Guid StartTrace(string operationName, string clientPlatform, Guid? userId = null, string? correlationId = null) => Guid.NewGuid();
        public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs) { }
        public void RecordStep(FunctionStepRecord step) { }
        public void RecordStageTelemetry(StageTelemetryRecord telemetry) { }
        public void RecordExternalApiCall(ExternalApiCallRecord apiCall) { }
        public void RecordException(ExceptionRecord exception) { }
    }
}
