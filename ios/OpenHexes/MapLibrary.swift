import Foundation

struct MapRequest: Encodable {
    let username: String
    let generation: String
    let map: CustomMap?
    let name: String?
}

struct MapResponse: Decodable {
    let maps: [CustomMap]
}

struct CustomMap: Codable, Equatable, Identifiable {
    struct Tile: Codable, Identifiable, Equatable {
        let q: Int
        let r: Int
        var res: String?
        var num: Int?
        var id: String { "\(q),\(r)" }
    }

    // Same on-wire order as js/ui/mapLibrary.js. Never use enum ordinals here.
    private static let resources = ["random", "wood", "brick", "sheep", "wheat", "ore", "desert", "gold"]
    private static let numbers = [0, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12]
    var name: String
    var tiles: [Tile]
    var id: String { name }

    init(name: String, tiles: [Tile]) {
        self.name = Self.label(name)
        self.tiles = tiles
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        // Old iPhone drafts contain only tiles.
        let name = try values.decodeIfPresent(String.self, forKey: .name) ?? "Custom map"
        let tiles = try values.decode([Tile].self, forKey: .tiles)
        self.init(name: name, tiles: tiles)
        guard valid else { throw CocoaError(.coderReadCorrupt) }
        for index in self.tiles.indices {
            if self.tiles[index].res == "random" { self.tiles[index].res = nil }
            if self.tiles[index].res == "desert" || self.tiles[index].num == 0 { self.tiles[index].num = nil }
        }
    }

    static func label(_ text: String) -> String {
        String(text.trimmingCharacters(in: .whitespacesAndNewlines).precomposedStringWithCanonicalMapping.unicodeScalars.prefix(24))
    }

    var valid: Bool {
        guard !name.unicodeScalars.contains(where: { $0.properties.generalCategory == .control }),
              tiles.count <= 91, Set(tiles.map(\.id)).count == tiles.count else { return false }
        return tiles.allSatisfy { tile in
            (-5...5).contains(tile.q) && (-5...5).contains(tile.r) && (-5...5).contains(tile.q + tile.r)
            && Self.resources.contains(tile.res ?? "random") && Self.numbers.contains(tile.num ?? 0)
        }
    }

    // OH1 carries the UTF-8 name and two bytes per tile, without session data.
    var shareLink: URL? {
        guard valid, !tiles.isEmpty else { return nil }
        var data = Data()
        for tile in tiles {
            guard let index = Self.resources.firstIndex(of: tile.res ?? "random") else { return nil }
            data.append(UInt8((tile.q + 5) * 16 + tile.r + 5))
            data.append(UInt8(index * 16 + (tile.num ?? 0)))
        }
        let code = "OH1." + Data(name.utf8).mapBase64 + "." + data.mapBase64
        return URL(string: "https://openhexes.com/?mapa=" + code)
    }

    static func imported(_ text: String) -> CustomMap? {
        var code = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard code.utf8.count <= 32768 else { return nil }
        if code.contains("://") {
            guard let value = URLComponents(string: code)?.queryItems?.first(where: { $0.name == "mapa" })?.value else { return nil }
            code = value
        }
        if !code.hasPrefix("OH1.") {
            guard let data = Data(base64Encoded: code) else { return nil }
            return try? JSONDecoder().decode(CustomMap.self, from: data)
        }
        let parts = code.components(separatedBy: ".")
        guard code.utf8.count <= 400, parts.count == 3, let label = Data(mapBase64: parts[1]),
              let name = String(data: label, encoding: .utf8), let data = Data(mapBase64: parts[2]),
              !data.isEmpty, data.count.isMultiple(of: 2) else { return nil }
        var tiles: [Tile] = []
        for index in stride(from: 0, to: data.count, by: 2) {
            let position = Int(data[index]), value = Int(data[index + 1])
            let terrain = value / 16, number = value % 16
            guard terrain < resources.count && numbers.contains(number) else { return nil }
            tiles.append(Tile(q: position / 16 - 5, r: position % 16 - 5, res: terrain == 0 ? nil : resources[terrain],
                              num: terrain == 6 || number == 0 ? nil : number))
        }
        let map = CustomMap(name: name, tiles: tiles)
        return map.valid ? map : nil
    }
}

private extension Data {
    var mapBase64: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    init?(mapBase64: String) {
        let raw = mapBase64.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: raw + String(repeating: "=", count: (4 - raw.utf8.count % 4) % 4))
    }
}

enum DeviceMaps {
    private static let key = "OpenHexes.localMaps"
    static func read() -> [CustomMap] {
        let defaults = UserDefaults.standard
        if let data = defaults.data(forKey: key), let maps = try? JSONDecoder().decode([CustomMap].self, from: data) { return maps }
        if let data = defaults.data(forKey: "OpenHexes.customMap"), let map = try? JSONDecoder().decode(CustomMap.self, from: data) { return [map] }
        return []
    }

    static func write(_ maps: [CustomMap]) throws {
        UserDefaults.standard.set(try JSONEncoder().encode(maps), forKey: key)
        UserDefaults.standard.removeObject(forKey: "OpenHexes.customMap")
    }
}
