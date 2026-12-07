'use strict';

const fs = require('fs');
const PDFDocument = require('pdfkit');
const documentHeader = require('./documentHeader');

function firstExisting(paths) {
  return paths.find(p => fs.existsSync(p)) || '';
}

const FONTS = {
  sans: firstExisting([
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  ]),
  sansBold: firstExisting([
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  ]),
  ml: firstExisting([
    '/usr/share/fonts/truetype/noto/NotoSansMalayalam-Regular.ttf',
    '/usr/share/fonts/noto/NotoSansMalayalam-Regular.ttf',
  ]),
  mlBold: firstExisting([
    '/usr/share/fonts/truetype/noto/NotoSansMalayalam-Bold.ttf',
    '/usr/share/fonts/noto/NotoSansMalayalam-Bold.ttf',
  ]),
};

function hasMalayalam(text) {
  return /[\u0D00-\u0D7F]/.test(String(text || ''));
}

function registerFonts(doc) {
  const registered = {
    sans: 'Helvetica',
    sansBold: 'Helvetica-Bold',
    ml: 'Helvetica',
    mlBold: 'Helvetica-Bold',
    hasMl: false,
  };
  if (fs.existsSync(FONTS.sans)) {
    doc.registerFont('CertSans', FONTS.sans);
    registered.sans = 'CertSans';
  }
  if (fs.existsSync(FONTS.sansBold)) {
    doc.registerFont('CertSansBold', FONTS.sansBold);
    registered.sansBold = 'CertSansBold';
  }
  if (fs.existsSync(FONTS.ml)) {
    doc.registerFont('CertMl', FONTS.ml);
    registered.ml = 'CertMl';
    registered.hasMl = true;
  }
  if (fs.existsSync(FONTS.mlBold)) {
    doc.registerFont('CertMlBold', FONTS.mlBold);
    registered.mlBold = 'CertMlBold';
    registered.hasMl = true;
  }
  return registered;
}

/**
 * Generates an A4 Landscape bilingual certificate PDF for an attended/passed exam.
 * @param {object} cert - Certificate payload from examManagement.getCertificate()
 * @returns {Promise<Buffer>}
 */
async function buildExamCertificatePdf(cert) {
  const headerData = await documentHeader.loadHeaderData(cert.organizationId);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fonts = registerFonts(doc);
    const pageW = doc.page.width;
    const pageH = doc.page.height;

    // Outer & inner ornamental borders
    doc.save();
    doc.lineWidth(3).strokeColor('#143d66').rect(22, 22, pageW - 44, pageH - 44).stroke();
    doc.lineWidth(1).strokeColor('#c59b27').rect(30, 30, pageW - 60, pageH - 60).stroke();
    doc.restore();

    // Organisation Header
    doc.y = 48;
    if (headerData?.logoBuffer) {
      try {
        doc.image(headerData.logoBuffer, (pageW / 2) - 24, 46, { fit: [48, 48], align: 'center' });
        doc.y = 100;
      } catch {
        doc.y = 54;
      }
    }

    const orgTitle = (headerData?.name || cert.organizationName || 'COOPERATIVE BANK').toUpperCase();
    doc.font(fonts.sansBold).fontSize(13).fillColor('#143d66').text(orgTitle, 48, doc.y, {
      width: pageW - 96,
      align: 'center',
    });

    const isCompletion = cert.certificateType === 'COMPLETION' || cert.status === 'PASSED';
    const mainTitle = isCompletion ? 'CERTIFICATE OF COMPLETION' : 'CERTIFICATE OF PARTICIPATION';

    doc.moveDown(0.5);
    doc.font(fonts.sansBold).fontSize(24).fillColor('#0f2b46').text(mainTitle, 48, doc.y, {
      width: pageW - 96,
      align: 'center',
      characterSpacing: 1.2,
    });

    if (fonts.hasMl) {
      doc.moveDown(0.2);
      const mlHeading = isCompletion ? 'പരീക്ഷാ വിജയ സർട്ടിഫിക്കറ്റ്' : 'പരീക്ഷാ പങ്കാളിത്ത സർട്ടിഫിക്കറ്റ്';
      doc.font(fonts.mlBold).fontSize(12).fillColor('#2c5282').text(mlHeading, 48, doc.y, {
        width: pageW - 96,
        align: 'center',
      });
    }

    // Gold divider
    const divY = doc.y + 10;
    doc.save().lineWidth(1.5).strokeColor('#c59b27').moveTo(pageW / 2 - 110, divY).lineTo(pageW / 2 + 110, divY).stroke().restore();
    doc.y = divY + 18;

    doc.font(fonts.sans).fontSize(11).fillColor('#475569').text('This is to certify that', 48, doc.y, {
      width: pageW - 96,
      align: 'center',
    });

    doc.moveDown(0.4);
    const empLabel = `${cert.employeeName || 'Employee'}${cert.empCode ? ` (${cert.empCode})` : ''}`;
    doc.font(fonts.sansBold).fontSize(20).fillColor('#0f172a').text(empLabel, 48, doc.y, {
      width: pageW - 96,
      align: 'center',
    });

    const roleBranch = [cert.designation, cert.branchName].filter(Boolean).join(' · ');
    if (roleBranch) {
      doc.moveDown(0.2);
      doc.font(fonts.sans).fontSize(10.5).fillColor('#475569').text(roleBranch, 48, doc.y, {
        width: pageW - 96,
        align: 'center',
      });
    }

    doc.moveDown(0.7);
    const actionLine = isCompletion
      ? 'has successfully completed and passed the assessment'
      : 'has attended and completed an assessment attempt for';
    doc.font(fonts.sans).fontSize(11).fillColor('#475569').text(actionLine, 48, doc.y, {
      width: pageW - 96,
      align: 'center',
    });

    doc.moveDown(0.4);
    const courseEn = cert.courseTitleEn || cert.examName || 'Compliance Assessment';
    doc.font(hasMalayalam(courseEn) && fonts.hasMl ? fonts.mlBold : fonts.sansBold)
      .fontSize(15)
      .fillColor('#143d66')
      .text(courseEn, 64, doc.y, { width: pageW - 128, align: 'center' });

    if (cert.courseTitleMl && fonts.hasMl) {
      doc.moveDown(0.25);
      doc.font(fonts.mlBold).fontSize(13).fillColor('#1e40af').text(cert.courseTitleMl, 64, doc.y, {
        width: pageW - 128,
        align: 'center',
      });
    }

    // Metadata box
    const boxY = Math.max(doc.y + 18, pageH - 175);
    const boxW = pageW - 120;
    doc.save();
    doc.roundedRect(60, boxY, boxW, 56, 6).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.restore();

    const colW = boxW / 4;
    const cols = [
      { label: 'SCORE ACHIEVED', value: cert.scorePercent != null ? `${cert.scorePercent}%` : 'Attended' },
      { label: 'STATUS', value: isCompletion ? 'PASSED' : 'ATTENDED' },
      { label: 'ISSUED ON', value: cert.passedAt || '-' },
      { label: cert.expiresAt ? 'VALID UNTIL' : 'ATTEMPTS', value: cert.expiresAt || String(cert.attemptsUsed || 1) },
    ];
    cols.forEach((c, idx) => {
      const cx = 60 + idx * colW;
      doc.font(fonts.sansBold).fontSize(8).fillColor('#64748b').text(c.label, cx + 8, boxY + 11, { width: colW - 16, align: 'center' });
      doc.font(fonts.sansBold).fontSize(12).fillColor('#0f172a').text(c.value, cx + 8, boxY + 27, { width: colW - 16, align: 'center' });
    });

    // Footer verification & signatory
    const footY = pageH - 86;
    doc.font(fonts.sans).fontSize(9).fillColor('#475569').text(`Verification ID: ${cert.certificateNumber}`, 60, footY);
    doc.font(fonts.sans).fontSize(8).fillColor('#64748b').text('Digitally generated by UCB-HRMS Assessment Portal', 60, footY + 14);

    doc.save().lineWidth(0.8).strokeColor('#94a3b8').moveTo(pageW - 220, footY + 6).lineTo(pageW - 60, footY + 6).stroke().restore();
    doc.font(fonts.sansBold).fontSize(9).fillColor('#1e293b').text('Authorised Signatory', pageW - 220, footY + 12, { width: 160, align: 'center' });

    doc.end();
  });
}

module.exports = { buildExamCertificatePdf };
