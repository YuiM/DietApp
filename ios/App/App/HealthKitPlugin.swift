import Foundation
import Capacitor
import HealthKit

/// ヘルスケアの体重・体脂肪率・歩数・アクティブエネルギー・睡眠を読み出し、体重を書き込むローカルプラグイン。
/// JS側からは registerPlugin('HealthKit') で呼び出す。
@objc(HealthKitPlugin)
public class HealthKitPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HealthKitPlugin"
    public let jsName = "HealthKit"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readWeights", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readDailyActivity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readBodyFat", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readSleep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveWeight", returnType: CAPPluginReturnPromise),
    ]

    private let store = HKHealthStore()

    private var readTypes: Set<HKObjectType> {
        [
            HKQuantityType(.bodyMass),
            HKQuantityType(.stepCount),
            HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.bodyFatPercentage),
            HKCategoryType(.sleepAnalysis),
        ]
    }

    private var shareTypes: Set<HKSampleType> {
        [HKQuantityType(.bodyMass)]
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
    }

    @objc func requestAuthorization(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("この端末ではヘルスケアを利用できません")
            return
        }
        store.requestAuthorization(toShare: shareTypes, read: readTypes) { success, error in
            if let error {
                call.reject(error.localizedDescription)
            } else {
                // 読み取り権限の可否はプライバシー保護のためアプリからは判別できない。
                // success はダイアログが表示・処理されたことだけを意味する。
                call.resolve(["completed": success])
            }
        }
    }

    /// 期間内の体重サンプル (kg) を古い順に返す（このアプリが書き込んだものは除く）
    @objc func readWeights(_ call: CAPPluginCall) {
        readSamples(call, type: HKQuantityType(.bodyMass), unit: .gramUnit(with: .kilo), key: "kg")
    }

    /// 期間内の体脂肪率サンプル (%) を古い順に返す
    @objc func readBodyFat(_ call: CAPPluginCall) {
        readSamples(call, type: HKQuantityType(.bodyFatPercentage), unit: .percent(), key: "pct", scale: 100)
    }

    private func readSamples(_ call: CAPPluginCall, type: HKQuantityType, unit: HKUnit, key: String, scale: Double = 1) {
        guard let (start, end) = range(call) else { return }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let ownBundle = Bundle.main.bundleIdentifier
        let query = HKSampleQuery(
            sampleType: type,
            predicate: predicate,
            limit: HKObjectQueryNoLimit,
            sortDescriptors: [sort]
        ) { _, samples, error in
            if let error {
                call.reject(error.localizedDescription)
                return
            }
            let items: [[String: Any]] = (samples as? [HKQuantitySample] ?? [])
                .filter { $0.sourceRevision.source.bundleIdentifier != ownBundle }
                .map {
                    [
                        "date": Self.localDay($0.startDate),
                        "timestamp": $0.startDate.timeIntervalSince1970 * 1000,
                        key: $0.quantity.doubleValue(for: unit) * scale,
                        "source": $0.sourceRevision.source.name,
                    ]
                }
            call.resolve(["samples": items])
        }
        store.execute(query)
    }

    /// 期間内に目覚めた日ごとの睡眠時間（分）。複数デバイスの重複は区間をまとめて数える
    @objc func readSleep(_ call: CAPPluginCall) {
        guard let (start, end) = range(call) else { return }
        // 前日夜からの睡眠を含めるため、開始を12時間前倒しする
        let predicate = HKQuery.predicateForSamples(withStart: start.addingTimeInterval(-12 * 3600), end: end)
        let asleep: Set<Int> = [
            HKCategoryValueSleepAnalysis.asleepUnspecified.rawValue,
            HKCategoryValueSleepAnalysis.asleepCore.rawValue,
            HKCategoryValueSleepAnalysis.asleepDeep.rawValue,
            HKCategoryValueSleepAnalysis.asleepREM.rawValue,
        ]
        let query = HKSampleQuery(
            sampleType: HKCategoryType(.sleepAnalysis),
            predicate: predicate,
            limit: HKObjectQueryNoLimit,
            sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
        ) { _, samples, error in
            if let error {
                call.reject(error.localizedDescription)
                return
            }
            let intervals = (samples as? [HKCategorySample] ?? [])
                .filter { asleep.contains($0.value) }
                .map { ($0.startDate, $0.endDate) }
                .sorted { $0.0 < $1.0 }
            // 重なる区間をまとめる
            var merged: [(Date, Date)] = []
            for iv in intervals {
                if let last = merged.last, iv.0 <= last.1 {
                    merged[merged.count - 1].1 = max(last.1, iv.1)
                } else {
                    merged.append(iv)
                }
            }
            var minutes: [String: Double] = [:]
            for (s, e) in merged where e > start && e <= end {
                minutes[Self.localDay(e), default: 0] += e.timeIntervalSince(s) / 60
            }
            let days = minutes.keys.sorted().map { ["date": $0, "sleepMin": Int(minutes[$0]!.rounded())] as [String: Any] }
            call.resolve(["days": days])
        }
        store.execute(query)
    }

    /// 体重 (kg) をヘルスケアに書き込む。date が今日なら現在時刻、それ以外はその日の正午で記録する
    @objc func saveWeight(_ call: CAPPluginCall) {
        guard let day = call.getString("date"), let kg = call.getDouble("kg"),
              let dayStart = Self.dayFormatter.date(from: day)
        else {
            call.reject("date と kg を指定してください")
            return
        }
        let type = HKQuantityType(.bodyMass)
        guard store.authorizationStatus(for: type) == .sharingAuthorized else {
            call.reject("ヘルスケアへの書き込みが許可されていません")
            return
        }
        let when = Self.localDay(Date()) == day ? Date() : dayStart.addingTimeInterval(12 * 3600)
        let sample = HKQuantitySample(
            type: type,
            quantity: HKQuantity(unit: .gramUnit(with: .kilo), doubleValue: kg),
            start: when,
            end: when
        )
        store.save(sample) { success, error in
            if let error {
                call.reject(error.localizedDescription)
            } else {
                call.resolve(["saved": success])
            }
        }
    }

    /// 期間内の日ごとの歩数とアクティブエネルギー (kcal)
    @objc func readDailyActivity(_ call: CAPPluginCall) {
        guard let (start, end) = range(call) else { return }
        let group = DispatchGroup()
        var steps: [String: Double] = [:]
        var energy: [String: Double] = [:]
        var failure: Error?
        let lock = NSLock()

        func collect(_ id: HKQuantityTypeIdentifier, unit: HKUnit, into assign: @escaping ([String: Double]) -> Void) {
            group.enter()
            let anchor = Calendar.current.startOfDay(for: start)
            let query = HKStatisticsCollectionQuery(
                quantityType: HKQuantityType(id),
                quantitySamplePredicate: HKQuery.predicateForSamples(withStart: start, end: end),
                options: .cumulativeSum,
                anchorDate: anchor,
                intervalComponents: DateComponents(day: 1)
            )
            query.initialResultsHandler = { _, results, error in
                defer { group.leave() }
                lock.lock(); defer { lock.unlock() }
                if let error {
                    // データが1件も無い場合のエラーは空として扱う
                    if (error as? HKError)?.code != .errorNoData { failure = error }
                    return
                }
                var map: [String: Double] = [:]
                results?.enumerateStatistics(from: start, to: end) { stats, _ in
                    if let sum = stats.sumQuantity() {
                        map[Self.localDay(stats.startDate)] = sum.doubleValue(for: unit)
                    }
                }
                assign(map)
            }
            store.execute(query)
        }

        collect(.stepCount, unit: .count()) { steps = $0 }
        collect(.activeEnergyBurned, unit: .kilocalorie()) { energy = $0 }

        group.notify(queue: .global()) {
            if let failure {
                call.reject(failure.localizedDescription)
                return
            }
            let days = Set(steps.keys).union(energy.keys).sorted().map { day -> [String: Any] in
                var item: [String: Any] = ["date": day]
                if let s = steps[day] { item["steps"] = Int(s.rounded()) }
                if let e = energy[day] { item["activeKcal"] = Int(e.rounded()) }
                return item
            }
            call.resolve(["days": days])
        }
    }

    // MARK: - helpers

    /// startDate / endDate を "YYYY-MM-DD" (端末のローカル日付) で受け取り、
    /// [startDate 0:00, endDate の翌日 0:00) の範囲に変換する
    private func range(_ call: CAPPluginCall) -> (Date, Date)? {
        guard let s = call.getString("startDate"), let e = call.getString("endDate"),
              let start = Self.dayFormatter.date(from: s),
              let endDay = Self.dayFormatter.date(from: e),
              let end = Calendar.current.date(byAdding: .day, value: 1, to: endDay)
        else {
            call.reject("startDate と endDate を YYYY-MM-DD 形式で指定してください")
            return nil
        }
        return (start, end)
    }

    private static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static func localDay(_ date: Date) -> String {
        dayFormatter.string(from: date)
    }
}
