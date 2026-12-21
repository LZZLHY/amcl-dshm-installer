import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;
import java.time.Instant;
import java.util.*;
import java.util.zip.*;
import java.math.BigInteger;
import java.util.stream.Stream;
import com.ohos.hapsigntool.HapSignTool;
import org.bouncycastle.asn1.x500.X500Name;
import org.bouncycastle.asn1.x509.BasicConstraints;
import org.bouncycastle.asn1.x509.Extension;
import org.bouncycastle.asn1.x509.KeyUsage;
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder;
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter;
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder;

/**
 * P2 离线负载测试。每轮独立测试 CA 和虚构设备，不使用真实开发者材料。
 * 密钥、签名包、Profile 仅在本次临时目录内存在。结果仅返回摘要和阶段。
 */
public final class LabSigner {
    static final String HAP = "641369dc719a4202ea4feb8b94518c6e2ff734284af4ac8795b166b0be46aed1";
    static final SecureRandom RANDOM = new SecureRandom();
    static final String ALGO = "SHA256withECDSA";
    static final PrintStream REPORT = System.out;
    static String stage = "initial";
    record Identity(KeyPair key, X509Certificate cert) {}

    // 测试根只用于验证完整签名/验签算法，系统不会信任它。
    static Identity create(String label, Identity parent, boolean ca) throws Exception {
        var gen = KeyPairGenerator.getInstance("EC");
        gen.initialize(new ECGenParameterSpec("secp256r1"), RANDOM);
        var k = gen.generateKeyPair();
        var name = new X500Name("O=AMCL Test Only,CN=Offline " + label);
        var issuer = parent == null ? name : X500Name.getInstance(parent.cert().getSubjectX500Principal().getEncoded());
        var now = Instant.now();
        var cb = new JcaX509v3CertificateBuilder(issuer, new BigInteger(128, RANDOM).setBit(0),
                Date.from(now.minusSeconds(600)), Date.from(now.plusSeconds(3600)), name, k.getPublic());
        cb.addExtension(Extension.basicConstraints, true, new BasicConstraints(ca));
        cb.addExtension(Extension.keyUsage, true, new KeyUsage(ca ? KeyUsage.keyCertSign | KeyUsage.cRLSign : KeyUsage.digitalSignature));
        var cert = new JcaX509CertificateConverter().getCertificate(cb.build(
            new JcaContentSignerBuilder(ALGO).build(parent == null ? k.getPrivate() : parent.key().getPrivate())));
        return new Identity(k, cert);
    }

    static String pem(X509Certificate c) throws Exception {
        return "-----BEGIN CERTIFICATE-----\n" +
            Base64.getMimeEncoder(64, new byte[]{10}).encodeToString(c.getEncoded()) + "\n-----END CERTIFICATE-----\n";
    }

    static String sha(Path path) throws Exception {
        var digest = MessageDigest.getInstance("SHA-256");
        try (var in = new java.security.DigestInputStream(Files.newInputStream(path), digest)) {
            in.transferTo(OutputStream.nullOutputStream());
        }
        return HexFormat.of().formatHex(digest.digest());
    }

    static void tool(String label, String... args) throws Exception {
        stage = label;
        if (!HapSignTool.processCmd(args)) throw new GeneralSecurityException(label);
    }

    // 小型输入为合成 ZIP，不含可运行逻辑；完整输入按原始 HAP 的精确摘要放行。
    static void exercise(Path dir, boolean full) throws Exception {
        stage = "input";
        Path src = full ? Path.of("amcl-unsigned.hap").toAbsolutePath() : dir.resolve("tiny.hap");
        String bundle = full ? "com.amcl.launcher" : "org.example.amcllab";
        if (full) {
            if (Files.size(src) != 133442397L || !sha(src).equals(HAP)) throw new IOException("fixture");
        } else {
            try (var zip = new ZipOutputStream(Files.newOutputStream(src))) {
                zip.putNextEntry(new ZipEntry("module.json"));
                zip.write(("{\"app\":{\"bundleName\":\"" + bundle + "\",\"versionCode\":1,\"versionName\":\"1.0\",\"minAPIVersion\":20},\"module\":{\"name\":\"entry\",\"type\":\"entry\"}}").getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        stage = "test-chain";
        var root = create("Root",null,true);
        var sub = create("Intermediate",root,true);
        var leaf = create("App",sub,false);
        var profile = create("Profile",sub,false);
        byte[] seed = new byte[24]; RANDOM.nextBytes(seed);
        String pass = HexFormat.of().formatHex(seed);
        var ks = KeyStore.getInstance("PKCS12");
        ks.load(null,null);
        for (var e : Map.of("app", leaf, "profile",profile).entrySet()) {
            ks.setKeyEntry(e.getKey(),e.getValue().key().getPrivate(),pass.toCharArray(),
                new X509Certificate[]{e.getValue().cert(),sub.cert(),root.cert()});
            Files.writeString(dir.resolve(e.getKey()+".cer"),pem(e.getValue().cert())+pem(sub.cert())+pem(root.cert()));
        }
        String store = dir.resolve("test.p12").toString();
        try (var out = Files.newOutputStream(Path.of(store))) { ks.store(out,pass.toCharArray()); }
        long now = Instant.now().getEpochSecond();
        String json = """
            {"version-name":"2.0.0","version-code":2,"uuid":"%s","type":"debug",
             "validity":{"not-before":%d,"not-after":%d},
             "bundle-info":{"developer-id":"OFFLINE-TEST","development-certificate":"%s",
             "bundle-name":"%s","apl":"normal","app-feature":"hos_normal_app"},
             "acls":{"allowed-acls":[]},"permissions":{"restricted-permissions":[]},
             "debug-info":{"device-ids":["%s"],"device-id-type":"udid"},"issuer":"AMCL Lab Test Only"}
            """.formatted(UUID.randomUUID(),now-60,now+1800,pem(leaf.cert()).replace("\n","\\n"),bundle,"0".repeat(64));
        var input = Files.writeString(dir.resolve("lab.json"),json);
        var signedProfile = dir.resolve("lab.p7b");
        tool("profile", "sign-profile","-mode","localSign","-keyAlias","profile","-keyPwd",pass,
             "-profileCertFile",dir.resolve("profile.cer").toString(),"-inFile",input.toString(),"-signAlg",ALGO,
             "-keystoreFile",store,"-keystorePwd",pass,"-outFile",signedProfile.toString());
        var signed = dir.resolve("test-signed.hap");
        tool("sign", "sign-app","-mode","localSign","-keyAlias","app","-keyPwd",pass,
             "-appCertFile",dir.resolve("app.cer").toString(),"-profileFile",signedProfile.toString(),
             "-keystoreFile",store,"-keystorePwd",pass,"-signAlg",ALGO,"-signCode","1",
             "-inFile",src.toString(),"-outFile",signed.toString());
        var checkProfile = dir.resolve("check.p7b");
        var checkChain = dir.resolve("check.cer");
        tool("verify", "verify-app","-inForm","zip","-inFile",signed.toString(),"-outCertChain",checkChain.toString(),
             "-outProfile",checkProfile.toString());
        stage = "binding";
        try (var in=Files.newInputStream(checkChain)) {
            var check=java.security.cert.CertificateFactory.getInstance("X.509").generateCertificates(in);
            if (!check.contains(leaf.cert()) || Files.mismatch(checkProfile,signedProfile)!=-1)
                throw new GeneralSecurityException("test binding");
        }
        if(full && !sha(src).equals(HAP)) throw new IOException("changed input");
        REPORT.println("AMCL_VERIFY_OK "+(full?"full":"tiny")+" "+Files.size(signed)+" "+sha(signed));
    }

    public static void main(String[] args) throws Exception {
        if (args.length!=1 || !Set.of("tiny","full").contains(args[0])) throw new IllegalArgumentException();
        var dir=Files.createTempDirectory("amcl-offline-");
        var sink=new PrintStream(OutputStream.nullOutputStream());
        System.setErr(sink); System.setOut(sink);
        int rc=0;
        try {
            exercise(dir,args[0].equals("full"));
        } catch (Throwable ex) {
            REPORT.println("AMCL_FAILED "+stage+" "+ex.getClass().getSimpleName());
            rc=1;
        } finally {
            try (Stream<Path> children=Files.list(dir)) {
                for(Path f: children.toList()) Files.delete(f);
            }
            Files.delete(dir);
        }
        REPORT.println("AMCL_TEMP_CLOSED");
        System.exit(rc);
    }
}
