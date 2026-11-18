import CoreFoundation
import Foundation

/// PeerJS 1.5 uses BinaryPack, whose string and binary tags differ from MessagePack.
enum BinaryPack {
    enum Failure: Error { case invalidValue }
    static let maxPacket = 2 * 1024 * 1024

    static func encode(_ value: Any) throws -> Data {
        var data = Data()
        try write(value, to: &data, depth: 0)
        return data
    }

    static func decode(_ data: Data) throws -> Any {
        guard data.count <= maxPacket else { throw Failure.invalidValue }
        var reader = Reader(bytes: Array(data))
        let value = try reader.value(depth: 0)
        guard reader.offset == data.count else { throw Failure.invalidValue }
        return value
    }

    private static func write(_ value: Any, to data: inout Data, depth: Int) throws {
        guard depth < 64, data.count < maxPacket else { throw Failure.invalidValue }
        switch value {
        case is NSNull:
            data.append(0xc0)
        case let bytes as Data:
            try writeLength(bytes.count, short: 0xa0, medium: 0xda, long: 0xdb, to: &data)
            data.append(bytes)
        case let text as String:
            let bytes = Data(text.utf8)
            try writeLength(bytes.count, short: 0xb0, medium: 0xd8, long: 0xd9, to: &data)
            data.append(bytes)
        case let number as NSNumber:
            if CFGetTypeID(number) == CFBooleanGetTypeID() {
                data.append(number.boolValue ? 0xc3 : 0xc2)
            } else if let integer = Int64(exactly: number.doubleValue) {
                if (0...127).contains(integer) {
                    data.append(UInt8(integer))
                } else if (-32 ... -1).contains(integer) {
                    data.append(UInt8(bitPattern: Int8(integer)))
                } else if let small = Int32(exactly: integer) {
                    data.append(0xd2)
                    append(UInt64(UInt32(bitPattern: small)), width: 4, to: &data)
                } else {
                    data.append(0xd3)
                    append(UInt64(bitPattern: integer), width: 8, to: &data)
                }
            } else {
                data.append(0xcb)
                append(number.doubleValue.bitPattern, width: 8, to: &data)
            }
        case let array as [Any]:
            try writeLength(array.count, short: 0x90, medium: 0xdc, long: 0xdd, to: &data)
            for item in array { try write(item, to: &data, depth: depth + 1) }
        case let map as [String: Any]:
            try writeLength(map.count, short: 0x80, medium: 0xde, long: 0xdf, to: &data)
            for (key, item) in map {
                try write(key, to: &data, depth: depth + 1)
                try write(item, to: &data, depth: depth + 1)
            }
        default:
            throw Failure.invalidValue
        }
        guard data.count <= maxPacket else { throw Failure.invalidValue }
    }

    private static func append(_ value: UInt64, width: Int, to data: inout Data) {
        for index in (0..<width).reversed() {
            data.append(UInt8(truncatingIfNeeded: value >> (index * 8)))
        }
    }

    private static func writeLength(_ count: Int, short: UInt8, medium: UInt8, long: UInt8, to data: inout Data) throws {
        guard count <= maxPacket else { throw Failure.invalidValue }
        if count < 16 { data.append(short + UInt8(count)) }
        else if count <= UInt16.max {
            data.append(medium)
            append(UInt64(count), width: 2, to: &data)
        } else {
            data.append(long)
            append(UInt64(count), width: 4, to: &data)
        }
    }

    private struct Reader {
        let bytes: [UInt8]
        var offset = 0

        mutating func take(_ count: Int) throws -> ArraySlice<UInt8> {
            guard count >= 0, count <= bytes.count - offset else { throw Failure.invalidValue }
            let start = offset
            offset += count
            return bytes[start..<offset]
        }

        mutating func number(_ count: Int) throws -> UInt64 {
            try take(count).reduce(0) { ($0 << 8) | UInt64($1) }
        }

        mutating func text(_ count: Int) throws -> String {
            guard let result = try String(bytes: take(count), encoding: .utf8) else { throw Failure.invalidValue }
            return result
        }

        mutating func array(_ count: Int, _ depth: Int) throws -> [Any] {
            guard count <= 50_000, count <= bytes.count - offset else { throw Failure.invalidValue }
            return try (0..<count).map { _ in try value(depth: depth + 1) }
        }

        mutating func map(_ count: Int, _ depth: Int) throws -> [String: Any] {
            guard count <= 50_000, count <= (bytes.count - offset) / 2 else { throw Failure.invalidValue }
            var result: [String: Any] = [:]
            for _ in 0..<count {
                guard let key = try value(depth: depth + 1) as? String else { throw Failure.invalidValue }
                result[key] = try value(depth: depth + 1)
            }
            return result
        }

        mutating func value(depth: Int) throws -> Any {
            guard depth < 64 else { throw Failure.invalidValue }
            let tag = try number(1)
            let small = Int(tag & 0x0f)
            switch tag {
            case 0x00...0x7f: return Int(tag)
            case 0xe0...0xff: return Int(tag) - 256
            case 0x80...0x8f: return try map(small, depth)
            case 0x90...0x9f: return try array(small, depth)
            case 0xa0...0xaf: return try Data(take(small))
            case 0xb0...0xbf: return try text(small)
            case 0xc0, 0xc1: return NSNull()
            case 0xc2: return false
            case 0xc3: return true
            case 0xca: return try Double(Float(bitPattern: UInt32(number(4))))
            case 0xcb: return try Double(bitPattern: number(8))
            case 0xcc...0xcf: return try number(1 << Int(tag - 0xcc))
            case 0xd0: return try Int8(bitPattern: UInt8(number(1)))
            case 0xd1: return try Int16(bitPattern: UInt16(number(2)))
            case 0xd2: return try Int32(bitPattern: UInt32(number(4)))
            case 0xd3: return try Int64(bitPattern: number(8))
            case 0xd8, 0xd9:
                let size = try Int(number(tag == 0xd8 ? 2 : 4))
                return try text(size)
            case 0xda, 0xdb:
                let size = try Int(number(tag == 0xda ? 2 : 4))
                return try Data(take(size))
            case 0xdc, 0xdd:
                let size = try Int(number(tag == 0xdc ? 2 : 4))
                return try array(size, depth)
            case 0xde, 0xdf:
                let size = try Int(number(tag == 0xde ? 2 : 4))
                return try map(size, depth)
            default: throw Failure.invalidValue
            }
        }
    }
}
