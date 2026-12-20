"""Inspect customer originals with bounded CPU/address space where supported."""
import json
import sys
import warnings

try:
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (256 * 1024 * 1024, 256 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
except (ImportError, OSError, ValueError):
    pass


def inspect(filename, extension):
    if extension == '.pdf':
        from pypdf import PdfReader
        try:
            reader = PdfReader(filename, strict=True)
            if reader.is_encrypted:
                return {'pages': None, 'reviewReason': 'PDF 已加密，请商家人工核实页数'}
            count = len(reader.pages)
            if count < 1 or count > 10000:
                return {'pages': None, 'reviewReason': 'PDF 页数超出自动核实范围，请商家人工核实'}
            return {'pages': count, 'reviewReason': ''}
        except Exception:
            return {'pages': None, 'reviewReason': 'PDF 无法可靠解析，请商家人工核实页数'}
    if extension in ('.jpg', '.jpeg', '.png'):
        from PIL import Image
        Image.MAX_IMAGE_PIXELS = 20_000_000
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        try:
            with Image.open(filename) as image:
                expected = 'PNG' if extension == '.png' else 'JPEG'
                if image.format != expected:
                    return {'invalid': True}
                image.verify()
            with Image.open(filename) as image:
                image.load()
            return {'pages': 1, 'reviewReason': ''}
        except Exception:
            return {'invalid': True}
    return {'pages': None, 'reviewReason': 'Office 文件需要商家打开原件核实页数'}


if __name__ == '__main__':
    try:
        result = inspect(sys.argv[1], sys.argv[2])
    except Exception:
        result = {'pages': None, 'reviewReason': '自动核页环境暂不可用，请商家人工核实页数'}
    print(json.dumps(result, ensure_ascii=True))
