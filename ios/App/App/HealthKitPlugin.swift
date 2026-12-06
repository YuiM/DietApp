import Foundation
import Capacitor
import HealthKit

/// ヘルスケアから体重・歩数・アクティブエネルギーを読み出すローカルプラグイン。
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
    ]

    private let store = HKHealthStore()

    private var readTypes: Set<HKObjectType> {
        [
            HKQuantityType(.bodyMass),
            HKQuantityType(.stepCount),
            HKQuantityType(.activeEnergyBurned),
        ]
    }

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": HKHealthStore.isHealthDataAvailable()])
    }

    @objc func requestAuthorization(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("この端末ではヘルスケアを利用できません")
            return
        }
        store.requestAuthorization(toShare: [], read: readTypes) { success, error in
            if let error {
                call.reject(error.localizedDescription)
            } else {
                // 読み取り権限の可否はプライバシー保護のためアプリからは判別できない。
                // success はダイアログが表示・処理されたことだけを意味する。
                call.resolve(["completed": success])
            }
        }
    }

    /// 期間内の体重サンプル (kg) を古い順に返す
    @objc func readWeights(_ call: CAPPluginCall) {
        guard let (start, end) = range(call) else { return }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let query = HKSampleQuery(
            sampleType: HKQuantityType(.bodyMass),
            predicate: predicate,
            limit: HKObjectQueryNoLimit,
            sortDescriptors: [sort]
        ) { _, samples, error in
            if let error {
                call.reject(error.localizedDescription)
                return
            }
            let kg = HKUnit.gramUnit(with: .kilo)
            let items: [[String: Any]] = (samples as? [HKQuantitySample] ?? []).map {
                [
                    "date": Self.localDay($0.startDate),
                    "timestamp": $0.startDate.timeIntervalSince1970 * 1000,
                    "kg": $0.quantity.doubleValue(for: kg),
                    "source": $0.sourceRevision.source.name,
                ]
            }
            call.resolve(["samples": items])
        }
        store.execute(query)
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
