"""构造 P1–P2 本地输入。只读取使用者给定的两个已知文件，拒绝写入工程目录。"""
from pathlib import Path
from zipfile import ZipFile, ZipInfo
from tempfile import TemporaryDirectory
import argparse
import hashlib
import shutil
import subprocess
import zlib

ROOT = Path(__file__).resolve().parents[1]
PINS = {
    'jre.apk': '3d70540059df8771a6329e1d9a0af665df0c3deee670cf32a049de713d8e289f',
    'jre.tar.gz': 'f7d69809b135d461742fd6f1cb89b09550486a1f4e01cf8509df9e139574a70a',
    'hap-sign-tool.jar': '9cee965bb292080a0d29fb48450091f5dcc9d010bb18da39175f581ffed7c4f4',
    'lab.jar': '611717a36021cc18e284594f6eba61ec6040fe23756ee9297ec9c76b10494c0f',
    'amcl-unsigned.hap': '641369dc719a4202ea4feb8b94518c6e2ff734284af4ac8795b166b0be46aed1'
}

def check(p, name):
    with p.open('rb') as source:
        if hashlib.file_digest(source, 'sha256').hexdigest() != PINS[name]:
            raise ValueError(f'摘要不符 {name}')

def build(args):
    # APK v2 为签名、元数据、数据三个 gzip 段，提取经过锁定的原始第三段。
    dest = args.out.resolve() / 'AMCL-Lab-v1'
    if dest.is_relative_to(ROOT):
        raise ValueError('请指定项目外的临时目录')
    check(args.apk, 'jre.apk')
    check(args.hap, 'amcl-unsigned.hap')
    dest.mkdir(parents=True, exist_ok=False)
    data = args.apk.read_bytes()
    for _ in range(2):
        decoder = zlib.decompressobj(31)
        decoder.decompress(data)
        data = decoder.unused_data
    (dest / 'jre.tar.gz').write_bytes(data)
    check(dest / 'jre.tar.gz', 'jre.tar.gz')
    target = dest / 'amcl-unsigned.hap'
    shutil.copyfile(args.hap, target)
    check(target, target.name)
    jar = dest / 'hap-sign-tool.jar'
    with ZipFile(target) as archive:
        jar.write_bytes(archive.read('resources/rawfile/sideload/hap-sign-tool.jar'))
    check(jar, jar.name)
    # 仅使用编译器。关闭注解处理，编译结果还需匹配插件中的固定摘要。
    with TemporaryDirectory(dir=dest.parent) as tmp:
        subprocess.run([args.javac, '--release', '17', '-proc:none', '-encoding', 'UTF-8',
                        '-cp', str(jar), '-d', tmp, str(ROOT / 'fixture/LabSigner.java')], check=True)
        with ZipFile(dest / 'lab.jar', 'x') as z:
            for cls in sorted(Path(tmp).glob('LabSigner*.class')):
                z.writestr(ZipInfo(cls.name), cls.read_bytes())
    check(dest / 'lab.jar', 'lab.jar')
    (dest / 'enable.txt').write_text('P1-P2 offline activation requested for this test device. No installation.\n',
                                     encoding='ascii', newline='\n')
    print(dest)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apk', required=True, type=Path)
    parser.add_argument('--hap', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--javac', default='javac')
    build(parser.parse_args())
