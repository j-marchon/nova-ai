import Foundation
import Capacitor

/* The iOS twin of NovaHttpPlugin.java. Streams a request to a service that
   refuses web pages (no CORS headers), which WKWebView would otherwise block.
   Resolves once status and headers are in, then sends the body as "chunk"
   events (whole lines, newlines kept) and finishes with "end" or "error".
   The JS side is nativeStream() in lib/api.js. */
@objc(NovaHttpPlugin)
public class NovaHttpPlugin: CAPPlugin, CAPBridgedPlugin, URLSessionDataDelegate {
    public let identifier = "NovaHttpPlugin"
    public let jsName = "NovaHttp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "stream", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
    ]

    private final class Job {
        let id: String
        let call: CAPPluginCall
        var resolved = false
        var pending = Data()
        init(id: String, call: CAPPluginCall) { self.id = id; self.call = call }
    }

    /* all state lives on this queue, which is also the session's delegate queue */
    private let q = DispatchQueue(label: "nova-http")
    private lazy var session: URLSession = {
        let ops = OperationQueue()
        ops.underlyingQueue = q
        ops.maxConcurrentOperationCount = 1
        let cfg = URLSessionConfiguration.default
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        cfg.urlCache = nil
        return URLSession(configuration: cfg, delegate: self, delegateQueue: ops)
    }()
    private var jobs: [Int: Job] = [:]
    private var tasks: [String: URLSessionDataTask] = [:]
    /* cancelled before or while the request started */
    private var cancelled = Set<String>()

    @objc func stream(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let raw = call.getString("url") else {
            call.reject("id and url are required"); return
        }
        guard let url = URL(string: raw), url.scheme == "https", url.user == nil, url.password == nil else {
            call.reject("Native providers require HTTPS."); return
        }
        let method = (call.getString("method") ?? "GET").uppercased()
        var req = URLRequest(url: url)
        req.httpMethod = method
        /* a thinking model can sit quiet for a while between lines */
        req.timeoutInterval = 300
        for (k, v) in call.getObject("headers") ?? [:] { req.setValue("\(v)", forHTTPHeaderField: k) }
        if let body = call.getString("body"), method != "GET", method != "HEAD" { req.httpBody = Data(body.utf8) }
        q.async {
            if self.cancelled.remove(id) != nil { call.reject("Cancelled"); return }
            let task = self.session.dataTask(with: req)
            self.jobs[task.taskIdentifier] = Job(id: id, call: call)
            self.tasks[id] = task
            task.resume()
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        if let id = call.getString("id") {
            q.async {
                if let task = self.tasks[id] { self.cancelled.insert(id); task.cancel() } else { self.cancelled.insert(id) }
            }
        }
        call.resolve()
    }

    /* no redirects, like the Android side: the 3xx comes back as it is */
    public func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                           newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                           completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let job = jobs[dataTask.taskIdentifier] else { completionHandler(.cancel); return }
        let http = response as? HTTPURLResponse
        var headers: [String: String] = [:]
        for (k, v) in http?.allHeaderFields ?? [:] { headers["\(k)"] = "\(v)" }
        job.resolved = true
        job.call.resolve(["status": http?.statusCode ?? 0, "headers": headers])
        completionHandler(.allow)
    }

    /* sends everything up to the last newline so far, so a line (and a UTF-8
       character, which never contains the newline byte) is never split */
    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let job = jobs[dataTask.taskIdentifier] else { return }
        job.pending.append(data)
        guard let cut = job.pending.lastIndex(of: 0x0A) else { return }
        let line = job.pending[job.pending.startIndex...cut]
        job.pending = Data(job.pending[job.pending.index(after: cut)...])
        emit(job.id, Data(line))
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        tasks.removeValue(forKey: job.id)
        let wasCancelled = cancelled.remove(job.id) != nil
        if let error = error {
            if !job.resolved { job.call.reject(wasCancelled ? "Cancelled" : error.localizedDescription) }
            else if !wasCancelled { notifyListeners("error", data: ["id": job.id, "message": error.localizedDescription]) }
            return
        }
        if !job.pending.isEmpty { emit(job.id, job.pending) }
        notifyListeners("end", data: ["id": job.id])
    }

    private func emit(_ id: String, _ data: Data) {
        if cancelled.contains(id) { return }
        notifyListeners("chunk", data: ["id": id, "text": String(decoding: data, as: UTF8.self)])
    }
}
