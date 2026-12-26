import { motion, useReducedMotion } from "framer-motion";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { FaAndroid } from "react-icons/fa";
import { FiArrowLeft, FiDownload, FiShield } from "react-icons/fi";
import logo from "../assets/logo.png";

const APK_DOWNLOAD_URL = "https://github.com/sandeep-yadav-94/startup/releases/download/v1.0.0/ProneX.apk";

const DownloadApp = () => {
  const shouldReduceMotion = useReducedMotion();

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#faf9f6] px-4 py-10 text-[#282723] sm:py-14">
      <motion.div
        initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto max-w-5xl"
      >
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#8b5840] transition hover:text-[#b95035]">
          <FiArrowLeft aria-hidden="true" /> Back to ProneX
        </Link>

        <section className="mt-6 overflow-hidden rounded-[2rem] border border-[#eee5d9] bg-white shadow-[0_24px_80px_-48px_rgba(69,51,34,0.35)]">
          <div className="grid lg:grid-cols-[1.2fr_0.8fr]">
            <div className="p-6 sm:p-10 lg:p-12">
              <div className="flex items-center gap-3">
                <img src={logo} alt="ProneX logo" className="h-12 w-12 rounded-2xl bg-[#fff7ec] p-1.5" />
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#edf7ed] px-3 py-1.5 text-xs font-bold text-[#397744]">
                  <FaAndroid aria-hidden="true" /> ANDROID APP
                </span>
              </div>

              <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-[#b95035]">ProneX mobile</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Download ProneX APK <span className="text-[#9a9188]">(v1.0)</span></h1>
              <p className="mt-4 max-w-xl text-sm leading-6 text-[#716c64] sm:text-base">
                Get faster order updates and instant alerts. Download the official Android installer from the ProneX GitHub release.
              </p>

              <a
                href={APK_DOWNLOAD_URL}
                className="mt-7 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#b95035] px-6 py-4 text-base font-bold text-white shadow-[0_12px_30px_-12px_rgba(185,80,53,0.8)] transition hover:-translate-y-0.5 hover:bg-[#a6432d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6432d] sm:w-auto"
              >
                <FiDownload aria-hidden="true" size={19} />
                Download ProneX APK (v1.0)
              </a>

              <div className="mt-8 rounded-2xl border border-[#f0e7db] bg-[#fcfaf6] p-5 sm:p-6">
                <h2 className="font-semibold text-[#302d29]">Install the app</h2>
                <ol className="mt-4 space-y-4">
                  <li className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#fff0e5] text-xs font-bold text-[#a75237]">1</span>
                    <p className="pt-1 text-sm leading-6 text-[#625e55]">Tap the download button and wait for <span className="font-semibold text-[#302d29]">ProneX.apk</span> to finish downloading.</p>
                  </li>
                  <li className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#fff0e5] text-xs font-bold text-[#a75237]">2</span>
                    <p className="pt-1 text-sm leading-6 text-[#625e55]">Open the downloaded APK. If Android asks, allow installs from this browser, then tap <span className="font-semibold text-[#302d29]">Install anyway</span>.</p>
                  </li>
                </ol>
                <p className="mt-4 flex items-start gap-2 border-t border-[#eee5d9] pt-4 text-xs leading-5 text-[#81796f]">
                  <FiShield className="mt-0.5 shrink-0 text-[#64816f]" aria-hidden="true" />
                  Install only the APK downloaded from this official ProneX release link.
                </p>
              </div>
            </div>

            <aside className="flex flex-col items-center justify-center border-t border-[#f0e7db] bg-gradient-to-br from-[#fff8ed] to-[#fff0e8] px-6 py-9 text-center lg:border-l lg:border-t-0">
              <motion.div
                animate={shouldReduceMotion ? undefined : { y: [0, -5, 0] }}
                transition={shouldReduceMotion ? undefined : { duration: 4, repeat: Infinity, ease: "easeInOut" }}
                className="rounded-3xl border border-white bg-white p-4 shadow-[0_18px_50px_-24px_rgba(76,54,34,0.35)]"
              >
                <QRCodeSVG
                  value={APK_DOWNLOAD_URL}
                  size={208}
                  level="H"
                  includeMargin
                  bgColor="#ffffff"
                  fgColor="#252c27"
                  title="Scan to download the ProneX Android APK"
                />
              </motion.div>
              <h2 className="mt-6 text-lg font-semibold text-[#302d29]">Scan to download</h2>
              <p className="mt-2 max-w-xs text-sm leading-6 text-[#716c64]">Open your phone camera and scan this QR code to get the APK directly on your Android device.</p>
            </aside>
          </div>
        </section>
      </motion.div>
    </main>
  );
};

export default DownloadApp;
