<?php
//############################################################
//# File:    okorion.php                                     #
//# Created: 2026-11-29                                      #
//# Author:  Patrik Sjokvist                                 #
//# -------------------------------------------------------- #
//# The frame of OK Orion (made in OCAD for A4 1:7 500, the  #
//# shapes are copied from it): the shield, a dark blue band #
//# with stars at the top, sides from dark to light blue and #
//# the waves at the bottom. Made for every paper (A4/A3,    #
//# portrait/landscape) and scale: the stars and the waves   #
//# are repeated over the width, A3 is 1.2 times larger. The #
//# title, the scale and the scale bar are in the band at    #
//# the top (no stars under the texts), what is paid in the  #
//# waves. 5 mm to the edge of the paper, so most printers   #
//# print all of it (HP/Brother laser about 4.2 mm, inkjet   #
//# 3-5 mm).                                                 #
//# -------------------------------------------------------- #
//# Modification History:                                    #
//# =====================                                    #
//# Date        By      Description                          #
//# ----------  ------  ------------------------------------ #
//# 2026-11-29  PatSjo  Initial version                      #
//############################################################

class MapExportFrame_okorion
{
  const MARGIN = 5;
  const NAVY = '#1D1768';
  const RED = '#DB1A21';
  const LIGHT_BLUE = '#009FDF';
  // The sizes of the original A4 frame (mm)
  const BAND_HEIGHT = 16.26;
  const SIDE_WIDTH = 2.42;
  // From the top of the waves (where they are flat) to the bottom
  const WAVES_HEIGHT = 7.12;
  const WAVE_PERIOD = 31.842;
  // The stars are repeated without the room of the shield (in the original nothing from 0 to the first star at 32.378
  // mm): from the first star to the last (199.2 mm) and the usual 4 mm between them
  const STAR_PATTERN_WIDTH = 170.82;
  const LOGO_X = 3.94;
  const LOGO_Y = 3.58;
  const LOGO_WIDTH = 24.719;
  const LOGO_HEIGHT = 27.301;
  // The white around the shield
  const LOGO_EDGE = 0.8;

  // The shield: white under it (the map is not seen through the white), dark blue, red (the star and ORION)
  private static $logoWhite = 'M24.638,2.441L24.68,3.122L24.698,3.803L24.719,4.501L24.698,5.221L24.68,5.983L24.62,6.763L24.56,7.542L24.44,8.322L24.321,9.14L24.179,9.941L24.038,10.781L23.841,11.621L23.597,12.46L23.357,13.282L23.079,14.161L22.758,14.982L22.44,15.822L22.059,16.683L21.639,17.54L21.198,18.362L20.697,19.181L20.158,20.003L19.618,20.782L19.018,21.601L18.38,22.38L17.678,23.16L16.979,23.883L16.2,24.642L15.318,25.322L14.499,26.021L13.54,26.663L12.598,27.301L12.559,27.301L11.539,26.663L10.597,26.021L9.719,25.322L8.879,24.642L8.079,23.883L7.32,23.16L6.6,22.38L5.898,21.601L5.278,20.842L4.678,20.02L4.12,19.202L3.62,18.38L3.14,17.54L2.699,16.683L2.3,15.861L1.94,15.042L1.598,14.161L1.298,13.342L1.041,12.502L0.797,11.663L0.579,10.841L0.399,10.001L0.279,9.162L0.18,8.382L0.06,7.542L0.018,6.763L0,5.983L0,5.2L0,4.48L0.039,3.761L0.099,3.02L0.18,2.36L0.677,2.402L1.139,2.462L1.598,2.501L2,2.522L2.459,2.522L2.879,2.54L3.26,2.582L3.679,2.582L4.039,2.54L4.459,2.522L4.819,2.522L5.218,2.462L5.539,2.441L5.898,2.402L6.279,2.3L6.639,2.24L6.978,2.201L7.338,2.103L7.638,2L8.019,1.88L8.357,1.803L8.699,1.662L9.038,1.563L9.359,1.383L9.719,1.263L10.058,1.122L10.4,0.963L10.777,0.762L11.158,0.582L11.518,0.381L11.878,0.18L12.22,0L12.598,0.18L13.017,0.441L13.399,0.621L13.801,0.822L14.161,0.981L14.58,1.161L14.94,1.323L15.318,1.443L15.72,1.563L16.08,1.7L16.439,1.803L16.88,1.88L17.24,2L17.618,2.103L17.999,2.163L18.419,2.201L18.8,2.3L19.181,2.36L19.579,2.402L19.939,2.441L20.338,2.462L20.757,2.501L21.1,2.522L21.481,2.522L21.879,2.522L22.278,2.522L22.659,2.522L23.058,2.522L23.439,2.501L23.841,2.501L24.261,2.462L24.638,2.441Z';
  private static $logoNavy = 'M24.638,2.441L24.68,3.122L24.698,3.803L24.719,4.501L24.698,5.221L24.68,5.983L24.62,6.763L24.56,7.542L24.44,8.322L24.321,9.14L24.179,9.941L24.038,10.781L23.841,11.621L23.597,12.46L23.357,13.282L23.079,14.161L22.758,14.982L22.44,15.822L22.059,16.683L21.639,17.54L21.198,18.362L20.697,19.181L20.158,20.003L19.618,20.782L19.018,21.601L18.38,22.38L17.678,23.16L16.979,23.883L16.2,24.642L15.318,25.322L14.499,26.021L13.54,26.663L12.598,27.301L12.559,27.301L11.539,26.663L10.597,26.021L9.719,25.322L8.879,24.642L8.079,23.883L7.32,23.16L6.6,22.38L5.898,21.601L5.278,20.842L4.678,20.02L4.12,19.202L3.62,18.38L3.14,17.54L2.699,16.683L2.3,15.861L1.94,15.042L1.598,14.161L1.298,13.342L1.041,12.502L0.797,11.663L0.579,10.841L0.399,10.001L0.279,9.162L0.18,8.382L0.06,7.542L0.018,6.763L0,5.983L0,5.2L0,4.48L0.039,3.761L0.099,3.02L0.18,2.36L0.677,2.402L1.139,2.462L1.598,2.501L2,2.522L2.459,2.522L2.879,2.54L3.26,2.582L3.679,2.582L4.039,2.54L4.459,2.522L4.819,2.522L5.218,2.462L5.539,2.441L5.898,2.402L6.279,2.3L6.639,2.24L6.978,2.201L7.338,2.103L7.638,2L8.019,1.88L8.357,1.803L8.699,1.662L9.038,1.563L9.359,1.383L9.719,1.263L10.058,1.122L10.4,0.963L10.777,0.762L11.158,0.582L11.518,0.381L11.878,0.18L12.22,0L12.598,0.18L13.017,0.441L13.399,0.621L13.801,0.822L14.161,0.981L14.58,1.161L14.94,1.323L15.318,1.443L15.72,1.563L16.08,1.7L16.439,1.803L16.88,1.88L17.24,2L17.618,2.103L17.999,2.163L18.419,2.201L18.8,2.3L19.181,2.36L19.579,2.402L19.939,2.441L20.338,2.462L20.757,2.501L21.1,2.522L21.481,2.522L21.879,2.522L22.278,2.522L22.659,2.522L23.058,2.522L23.439,2.501L23.841,2.501L24.261,2.462L24.638,2.441ZM3.478,6.322L6.318,6.361L7.26,3.623L8.357,6.322L11.218,6.322L8.978,7.98L9.719,10.862L7.359,9.14L5.038,10.742L5.8,8.061L3.56,6.403L3.478,6.322ZM23.858,5.08L23.858,5.182L23.841,5.341L23.841,5.5L23.841,5.641L23.841,5.821L23.841,5.983L23.841,6.181L23.841,6.322L23.798,6.502L23.798,6.703L23.798,6.9L23.798,7.123L23.781,7.303L23.781,7.521L23.781,7.68L23.781,7.92L23.738,8.121L23.738,8.361L23.7,8.562L23.7,8.802L23.678,9.003L23.618,9.2L23.597,9.402L23.558,9.62L23.537,9.821L23.499,10.04L23.439,10.241L23.417,10.442L23.379,10.64L23.319,10.862L23.259,11.063L23.199,11.243L5.898,20.26L4.978,19.001L4.279,17.882L3.56,16.521L3.26,15.822L23.858,5.08Z';
  private static $logoRed = 'M22.539,6.562L22.638,10.961L21.738,11.423L20.26,9.603L20.26,12.143L19.181,12.802L19.138,8.121L19.918,7.842L21.618,9.641L21.579,6.9L22.539,6.562ZM13.3,11.102L13.497,15.66L14.4,15.18L14.259,10.64L13.3,11.102ZM3.478,6.322L6.318,6.361L7.26,3.623L8.357,6.322L11.218,6.322L8.978,7.98L9.719,10.862L7.359,9.14L5.038,10.742L5.8,8.061L3.56,6.403L3.478,6.322ZM6.978,14.482L6.798,14.482L6.639,14.52L6.481,14.563L6.318,14.623L6.16,14.721L6.061,14.803L5.898,14.94L5.778,15.081L5.659,15.222L5.56,15.402L5.5,15.621L5.419,15.822L5.359,15.921L5.359,16.041L5.32,16.221L5.32,16.323L5.299,16.461L5.278,16.623L5.278,16.76L5.26,16.902L5.26,17.06L5.26,17.223L5.278,17.36L5.278,17.54L5.299,17.681L5.32,17.78L5.338,17.942L5.359,18.041L5.419,18.161L5.419,18.26L5.5,18.461L5.62,18.641L5.719,18.821L5.838,18.941L5.958,19.022L6.1,19.142L6.258,19.202L6.378,19.24L6.558,19.3L6.738,19.343L6.918,19.343L7.08,19.343L7.218,19.3L7.419,19.24L7.56,19.181L7.719,19.061L7.839,18.962L7.959,18.842L8.079,18.662L8.177,18.521L8.259,18.362L8.357,18.122L8.438,17.942L8.438,17.801L8.481,17.702L8.558,17.561L8.558,17.462L8.601,17.343L8.601,17.223L8.618,17.06L8.618,16.94L8.661,16.782L8.661,16.662L8.661,16.503L8.618,16.362L8.601,16.242L8.601,16.101L8.558,15.96L8.52,15.861L8.438,15.66L8.357,15.48L8.259,15.261L8.177,15.102L8.057,14.961L7.92,14.841L7.779,14.743L7.62,14.64L7.458,14.601L7.32,14.52L7.119,14.482L6.978,14.482ZM7.08,15.621L7.218,15.66L7.32,15.78L7.38,15.9L7.458,16.101L7.458,16.221L7.458,16.323L7.458,16.461L7.479,16.623L7.479,16.76L7.458,16.94L7.458,17.103L7.458,17.24L7.458,17.36L7.419,17.54L7.38,17.621L7.359,17.72L7.26,17.942L7.2,18.041L7.098,18.161L6.9,18.221L6.78,18.2L6.66,18.161L6.481,17.942L6.378,17.78L6.339,17.681L6.339,17.54L6.318,17.381L6.318,17.24L6.318,17.081L6.318,16.902L6.318,16.76L6.318,16.662L6.339,16.461L6.361,16.362L6.421,16.161L6.519,16.002L6.6,15.861L6.738,15.741L6.84,15.66L6.999,15.621L7.08,15.621ZM16.799,9.303L16.619,9.303L16.439,9.342L16.298,9.38L16.14,9.423L15.998,9.521L15.857,9.641L15.759,9.74L15.579,9.86L15.459,10.04L15.399,10.22L15.318,10.421L15.279,10.622L15.198,10.76L15.18,10.862L15.159,11.003L15.138,11.123L15.078,11.282L15.078,11.402L15.078,11.543L15.078,11.702L15.078,11.882L15.078,12.04L15.078,12.203L15.078,12.34L15.078,12.481L15.138,12.622L15.159,12.721L15.198,12.88L15.198,12.982L15.279,13.06L15.318,13.282L15.42,13.48L15.557,13.603L15.639,13.762L15.78,13.843L15.938,13.942L16.058,14.002L16.221,14.101L16.379,14.122L16.581,14.161L16.739,14.161L16.898,14.161L17.078,14.122L17.24,14.041L17.378,13.963L17.519,13.861L17.66,13.783L17.759,13.642L17.9,13.48L17.999,13.342L18.119,13.12L18.217,12.961L18.26,12.721L18.277,12.64L18.337,12.502L18.38,12.361L18.38,12.241L18.397,12.143L18.419,12.002L18.44,11.882L18.44,11.74L18.44,11.543L18.44,11.462L18.44,11.321L18.44,11.222L18.44,11.063L18.397,10.94L18.38,10.82L18.359,10.661L18.277,10.481L18.217,10.28L18.119,10.082L17.999,9.941L17.9,9.74L17.738,9.641L17.618,9.56L17.459,9.483L17.3,9.38L17.12,9.342L16.979,9.303L16.799,9.303ZM16.979,10.442L17.099,10.601L17.18,10.661L17.24,10.841L17.258,11.003L17.3,11.222L17.318,11.321L17.318,11.462L17.318,11.543L17.318,11.74L17.258,11.882L17.258,12.061L17.24,12.203L17.24,12.34L17.198,12.46L17.18,12.562L17.099,12.721L17.039,12.88L16.919,12.961L16.718,13.021L16.619,13.021L16.478,12.961L16.298,12.742L16.221,12.58L16.2,12.481L16.2,12.34L16.14,12.203L16.14,12.061L16.14,11.882L16.14,11.702L16.14,11.543L16.161,11.483L16.2,11.282L16.221,11.081L16.281,10.901L16.32,10.781L16.379,10.661L16.538,10.52L16.619,10.481L16.76,10.442L16.898,10.442L16.979,10.442ZM9.278,17.942L9.2,13.282L11.419,12.143L11.578,12.143L11.719,12.143L11.839,12.143L11.998,12.143L12.1,12.203L12.199,12.22L12.379,12.34L12.538,12.502L12.658,12.682L12.778,12.88L12.82,13.12L12.88,13.222L12.88,13.36L12.88,13.48L12.88,13.582L12.82,13.723L12.82,13.843L12.799,13.921L12.76,14.041L12.658,14.161L12.64,14.263L12.478,14.482L12.34,14.64L12.199,14.743L12.079,14.803L12.76,16.083L11.779,16.542L11.081,15.321L10.319,15.741L10.298,17.36L9.278,17.942ZM10.298,13.822L11.458,13.162L11.638,13.162L11.74,13.222L11.818,13.36L11.878,13.561L11.878,13.741L11.839,13.843L11.779,13.963L11.719,14.101L10.319,14.841L10.298,13.822Z';
  // One period of the top of the waves from (0, 0) to (31.842, 0), and its white line
  private static $wave = 'C4.301,0.039 6.682,-0.06 10.584,-0.18C13.801,-0.342 15.664,-0.561 20.2,-1.721C22.984,-2.342 24.381,-3.542 27.182,-3.041C28.021,-2.921 28.261,-2.42 28.223,-1.781C28.201,-1.4 28.184,-2.342 27.503,-2.342C26.783,-2.342 26.222,-1.742 26.762,-0.741C27.281,0.06 29.761,0 31.842,0';
  private static $waveLine = 'M13.741,0.54C16.662,0.099 18.161,-0.102 21.001,-0.921C22.141,-1.242 22.684,-1.541 23.883,-1.82C24.543,-1.982 25.224,-2.201 25.584,-1.601C25.682,-1.481 25.361,-1.541 25.28,-1.383C25.062,-0.942 25.062,-0.42 25.421,-0.081C26.064,0.54 26.603,0.678 27.461,0.72C29.722,0.857 30.861,0.819 33.123,0.759C33.303,0.759 32.844,0.879 32.66,0.9C30.544,1.037 29.503,1.26 27.383,1.14C26.064,1.037 25.344,1.059 24.162,0.498C23.862,0.318 23.703,0.099 23.703,-0.222C23.703,-0.402 23.823,-0.501 24.003,-0.522C24.201,-0.599 23.802,-0.822 23.601,-0.839C22.761,-0.959 22.321,-0.801 21.523,-0.621C19.682,-0.162 18.761,0.078 16.881,0.3C15.801,0.438 15.283,0.54 14.221,0.54L13.741,0.54Z';
  // The colours of the sides from the top to the bottom
  private static $sideColors = array('#1D1768', '#182771', '#10347B', '#0B4084', '#044D8F', '#00599B', '#0065A6', '#0073B3', '#0081C1', '#008FCE', '#009FDF');
  // The stars in the band: the box (x0, y0, x1, y1) and the path, mm from the upper left corner of the band
  private static $stars = array(
    array(32.378, 1.259, 40.238, 8.7, 'M32.519,4.177L34.72,5.817L33.941,8.558L36.301,6.918L38.739,8.7L37.98,5.719L40.238,4.039L37.299,4.039L36.241,1.259L35.239,4.117L32.378,4.057L32.6,4.237L32.519,4.177Z'),
    array(48.839, 7.818, 56.42, 15.48, 'M51.618,12.598L51.661,15.48L53.439,13.219L56.24,14.259L54.698,11.617L56.42,9.377L53.559,10.178L51.798,7.818L51.661,10.82L48.839,11.557L51.618,12.598Z'),
    array(38.7, 10.28, 42.28, 13.839, 'M39.959,12.52L39.899,13.839L40.841,12.859L42.101,13.399L41.42,12.139L42.28,11.137L40.961,11.419L40.16,10.28L40.019,11.659L38.7,11.959L39.959,12.52Z'),
    array(68.841, 10.079, 72.499, 13.557, 'M69.959,12.259L69.659,13.557L70.739,12.718L71.9,13.48L71.48,12.139L72.499,11.299L71.12,11.359L70.559,10.079L70.16,11.419L68.841,11.458L69.959,12.259Z'),
    array(44.94, 3.097, 48.62, 6.618, 'M45.999,5.26L45.681,6.579L46.778,5.757L47.9,6.618L47.558,5.218L48.62,4.438L47.219,4.438L46.74,3.097L46.299,4.459L44.94,4.459L45.999,5.26Z'),
    array(64.04, 2.558, 67.62, 6.219, 'M64.879,4.477L64.22,5.62L65.479,5.14L66.4,6.219L66.4,4.798L67.62,4.297L66.28,3.937L66.121,2.558L65.338,3.757L64.04,3.397L64.879,4.477Z'),
    array(78.278, 2.9, 85.718, 10.717, 'M79.939,6.678L78.278,8.978L81.061,8.237L82.719,10.717L82.998,7.698L85.718,6.879L82.959,5.877L82.899,2.9L81.001,5.26L78.278,4.198L79.939,6.678Z'),
    array(181.098, 10.777, 184.58, 14.418, 'M182.379,11.899L183.24,10.777L183.279,12.178L184.58,12.619L183.279,13.039L183.159,14.418L182.379,13.279L181.098,13.66L181.86,12.559L181.12,11.377L182.379,11.899Z'),
    array(94.22, 1.397, 97.681, 5.059, 'M94.978,3.157L94.22,4.258L95.479,3.919L96.28,5.059L96.379,3.679L97.681,3.26L96.379,2.798L96.34,1.397L95.479,2.519L94.241,2.018L94.978,3.157Z'),
    array(109.259, 3.32, 112.959, 6.819, 'M110.359,5.457L110,6.759L111.118,5.958L112.24,6.819L111.88,5.419L112.959,4.618L111.58,4.618L111.1,3.32L110.578,4.66L109.259,4.639L110.359,5.457Z'),
    array(160.26, 2.977, 168.081, 10.597, 'M162.38,7.317L161.318,9.998L163.819,8.58L166.021,10.597L165.619,7.62L168.081,6.16L165.16,5.86L164.458,2.977L163.1,5.697L160.26,5.299L162.38,7.317Z'),
    array(126.199, 5.937, 129.819, 9.557, 'M127.141,7.899L126.538,9.077L127.78,8.498L128.718,9.557L128.619,8.139L129.819,7.56L128.499,7.299L128.259,5.937L127.561,7.158L126.199,6.879L127.141,7.899Z'),
    array(87.461, 10.1, 91.08, 13.698, 'M88.399,12.019L87.778,13.24L89.02,12.679L89.958,13.698L89.881,12.28L91.08,11.677L89.761,11.419L89.479,10.1L88.78,11.299L87.461,11L88.399,12.019Z'),
    array(150.618, 10.019, 154.22, 13.638, 'M151.539,11.938L150.961,13.137L152.16,12.58L153.141,13.638L153.039,12.22L154.22,11.617L152.88,11.359L152.64,10.019L151.938,11.197L150.618,10.94L151.539,11.938Z'),
    array(138.899, 1.178, 142.561, 4.618, 'M139.979,3.277L139.64,4.558L140.72,3.778L141.859,4.618L141.46,3.2L142.561,2.438L141.161,2.438L140.66,1.178L140.24,2.459L138.899,2.438L139.979,3.277Z'),
    array(135.58, 10.04, 139.28, 13.48, 'M136.698,12.157L136.338,13.437L137.439,12.658L138.578,13.48L138.201,12.118L139.28,11.299L137.901,11.299L137.379,10.04L136.959,11.338L135.58,11.317L136.698,12.157Z'),
    array(114.579, 6.717, 122.481, 14.259, 'M118.438,12.379L120.798,14.259L120.121,11.257L122.481,9.638L119.539,9.557L118.438,6.717L117.479,9.56L114.579,9.518L116.939,11.278L116.18,14.019L118.438,12.379Z'),
    array(97.638, 5.997, 101.339, 9.518, 'M98.718,8.16L98.4,9.458L99.501,8.7L100.598,9.518L100.281,8.117L101.339,7.32L99.96,7.32L99.459,5.997L99,7.359L97.638,7.32L98.718,8.16Z'),
    array(184.958, 2.138, 188.641, 5.62, 'M186.041,4.279L185.66,5.577L186.799,4.798L187.921,5.62L187.558,4.219L188.641,3.44L187.258,3.44L186.761,2.138L186.298,3.5L184.958,3.44L186.041,4.279Z'),
    array(172.48, 8.417, 176.181, 11.917, 'M173.581,10.559L173.221,11.878L174.318,11.077L175.44,11.917L175.101,10.52L176.181,9.758L174.759,9.758L174.279,8.417L173.799,9.779L172.48,9.758L173.581,10.559Z'),
    array(191.34, 6.537, 199.2, 13.899, 'M193.679,11.06L192.941,13.797L195.28,12.157L197.718,13.899L196.921,10.978L199.2,9.278L196.261,9.278L195.22,6.537L194.218,9.359L191.34,9.317L193.679,11.06Z')
  );

  private function factor($iPaper)
  {
    return $iPaper == 'A3' ? 1.2 : 1;
  }

  public function layout($iPaper, $iOrientation)
  {
    list($width, $height) = mapExportPaperSize($iPaper, $iOrientation);
    $f = $this->factor($iPaper);
    $x = self::MARGIN + self::SIDE_WIDTH * $f;
    $y = self::MARGIN + self::BAND_HEIGHT * $f;
    return array(
      'paper' => $iPaper,
      'orientation' => $iOrientation,
      'pageWidth' => $width,
      'pageHeight' => $height,
      'mapX' => $x,
      'mapY' => $y,
      'mapWidth' => $width - self::MARGIN - self::SIDE_WIDTH * $f - $x,
      // To where the waves are flat, the waves are drawn over the map
      'mapHeight' => $height - self::MARGIN - self::WAVES_HEIGHT * $f - $y,
      // The copyright above the tops of the waves (3.5 mm over the flat part)
      'attributionRight' => $width - self::MARGIN - self::SIDE_WIDTH * $f - 1,
      'attributionBottom' => $height - self::MARGIN - self::WAVES_HEIGHT * $f - 4.2 * $f,
      // The tops of the waves over the bottom of the map, and the shield (with its white edge) over the upper left corner
      // of the map (left, top, right, bottom)
      'overMap' => array(
        array($x, $height - self::MARGIN - (self::WAVES_HEIGHT + 3.6) * $f, $width - self::MARGIN, $height - self::MARGIN),
        array(self::MARGIN + (self::LOGO_X - self::LOGO_EDGE) * $f, $y,
              self::MARGIN + (self::LOGO_X + self::LOGO_WIDTH + self::LOGO_EDGE) * $f,
              self::MARGIN + (self::LOGO_Y + self::LOGO_HEIGHT + self::LOGO_EDGE) * $f)
      )
    );
  }

  private function text($iX, $iY, $iText, $iSize, $iBold, $iItalic, $iAnchor = 'start', $iColor = '#ffffff')
  {
    return sprintf('<text x="%s" y="%s" font-family="Helvetica, Arial, sans-serif" font-size="%s"%s%s%s fill="%s">%s</text>',
                   mapExportSvgNumber($iX), mapExportSvgNumber($iY), mapExportSvgNumber($iSize), $iBold ? ' font-weight="bold"' : '',
                   $iItalic ? ' font-style="italic"' : '', $iAnchor == 'start' ? '' : ' text-anchor="' . $iAnchor . '"', $iColor,
                   mapExportXml($iText));
  }

  // A colour between the colours of the sides, 0 = top and 1 = bottom
  private function sideColor($iPosition)
  {
    $count = count(self::$sideColors);
    $position = max(0, min(1, $iPosition)) * ($count - 1);
    $index = min($count - 2, (int) floor($position));
    $t = $position - $index;
    $a = array_map('hexdec', str_split(substr(self::$sideColors[$index], 1), 2));
    $b = array_map('hexdec', str_split(substr(self::$sideColors[$index + 1], 1), 2));
    return sprintf('#%02X%02X%02X', round($a[0] + ($b[0] - $a[0]) * $t), round($a[1] + ($b[1] - $a[1]) * $t), round($a[2] + ($b[2] - $a[2]) * $t));
  }

  // The path moved to x, y and scaled
  private function place($iPath, $iX, $iY, $iFactor)
  {
    return preg_replace_callback('/(-?[\d.]+),(-?[\d.]+)/', function ($iMatch) use ($iX, $iY, $iFactor) {
      return mapExportSvgNumber($iX + floatval($iMatch[1]) * $iFactor) . ',' . mapExportSvgNumber($iY + floatval($iMatch[2]) * $iFactor);
    }, $iPath);
  }

  public function svg($iLayout, $iInfo)
  {
    $n = 'mapExportSvgNumber';
    $f = $this->factor($iLayout['paper']);
    $w = $iLayout['pageWidth'];
    $h = $iLayout['pageHeight'];
    $left = self::MARGIN;
    $top = self::MARGIN;
    $right = $w - self::MARGIN;
    $bottom = $h - self::MARGIN;
    $bandBottom = $top + self::BAND_HEIGHT * $f;
    $side = self::SIDE_WIDTH * $f;
    $flat = $bottom - self::WAVES_HEIGHT * $f;

    // White outside the frame (the map is drawn under the frame, it can go outside its rectangle)
    $svg = sprintf('<path fill="#ffffff" fill-rule="evenodd" d="M0,0 H%1$s V%2$s H0 Z M%3$s,%4$s V%6$s H%5$s V%4$s Z"/>',
                   $n($w), $n($h), $n($iLayout['mapX']), $n($iLayout['mapY']), $n($iLayout['mapX'] + $iLayout['mapWidth']),
                   $n($iLayout['mapY'] + $iLayout['mapHeight']));

    // The sides, from dark to light blue in small steps (they overlap a little, no lines between them)
    $steps = 40;
    $sideHeight = $flat - $bandBottom + 1;
    for ($i = 0; $i < $steps; $i++)
    {
      $y = $bandBottom - 0.5 + $i * $sideHeight / $steps;
      $color = $this->sideColor(($i + 0.5) / $steps);
      foreach (array($left, $right - $side) as $x)
      {
        $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>', $n($x), $n($y), $n($side), $n($sideHeight / $steps + 0.05), $color);
      }
    }

    // The waves: flat, a wave every period, down at the right side
    $waves = sprintf('M%s,%s L%s,%s', $n($left), $n($bottom), $n($left), $n($flat));
    $lines = '';
    for ($x = $left; $x + self::WAVE_PERIOD * $f <= $right - 3 * $f; $x += self::WAVE_PERIOD * $f)
    {
      $waves .= ' L' . $n($x) . ',' . $n($flat) . ' ' . $this->place(self::$wave, $x, $flat, $f);
      $lines .= '<path fill="#ffffff" d="' . $this->place(self::$waveLine, $x, $flat, $f) . '"/>';
    }
    $waves .= sprintf(' L%s,%s L%s,%s Z', $n($right), $n($flat), $n($right), $n($bottom));
    $svg .= '<path fill="' . self::LIGHT_BLUE . '" d="' . $waves . '"/>' . $lines;

    // The band at the top
    $svg .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>', $n($left), $n($top), $n($right - $left), $n($bandBottom - $top),
                    self::NAVY);

    // The scale and the scale bar to the right
    $scaleRight = $right - 3 * $f;
    $scaleText = '1:' . mapExportThousands($iInfo['scale']);
    $barMeters = mapExportScaleBarMeters($iInfo['scale']);
    $barMm = $barMeters * 1000 / $iInfo['scale'];
    $scale = $this->text($scaleRight, $top + 6.4 * $f, $scaleText, 5 * $f, true, false, 'end');
    $barX = $scaleRight - $barMm - 1.5 * $f;
    $barY = $top + 8.4 * $f;
    for ($i = 0; $i < 4; $i++)
    {
      $scale .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>', $n($barX + $i * $barMm / 4), $n($barY), $n($barMm / 4),
                        $n(1.2 * $f), $i % 2 == 0 ? '#ffffff' : self::NAVY);
    }
    $scale .= sprintf('<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="#ffffff" stroke-width="%s"/>', $n($barX), $n($barY),
                      $n($barMm), $n(1.2 * $f), $n(0.2 * $f));
    $labelY = $barY + 3.8 * $f;
    $scale .= $this->text($barX, $labelY, '0', 2.2 * $f, false, false, 'middle');
    $scale .= $this->text($barX + $barMm / 2, $labelY, mapExportThousands($barMeters / 2), 2.2 * $f, false, false, 'middle');
    $scale .= $this->text($barX + $barMm, $labelY, mapExportThousands($barMeters) . ' m', 2.2 * $f, false, false, 'middle');
    $scaleLeft = min($barX - 1.5 * $f, $scaleRight - mapExportTextWidth($scaleText, 5 * $f, true));

    // The title and the course, the page when there are more than one
    $titleX = $left + (self::LOGO_X + self::LOGO_WIDTH + 3) * $f;
    $titleWidth = max(10, $scaleLeft - 4 * $f - $titleX);
    $subtitle = $iInfo['subtitle'];
    $pageCount = isset($iInfo['pageCount']) ? $iInfo['pageCount'] : $iInfo['cols'] * $iInfo['rows'];
    if ($pageCount > 1)
    {
      $subtitle .= ($subtitle == '' ? '' : ' · ') . 'Sida ' . ($iInfo['pageIndex'] + 1) . ' av ' . $pageCount;
    }
    // A long subtitle smaller
    list($subtitleLines, $subtitleSize) = mapExportFitLines(array($subtitle), 3.2 * $f, 2.6 * $f, false, $titleWidth);
    $subtitle = $subtitleLines[0];
    // The title on one line only when some of the stars are still seen beside it, else on two lines (half each), a
    // little smaller when there is a subtitle under them. Smaller when the lines still are too wide.
    $titleSize = 5.6 * $f;
    $oneLineWidth = max($titleWidth / 2, $titleWidth - 30 * $f);
    $titleLines = mapExportSplitTitle($iInfo['title'], $titleSize, $oneLineWidth);
    if (count($titleLines) > 1 && $subtitle != '')
    {
      $titleSize = 4.4 * $f;
    }
    list($titleLines, $titleSize) = mapExportFitLines($titleLines, $titleSize, 3.4 * $f, true, count($titleLines) > 1 ? $titleWidth : $oneLineWidth);
    $lines = array();
    foreach ($titleLines as $line)
    {
      $lines[] = array($line, $titleSize, true);
    }
    if ($subtitle != '')
    {
      $lines[] = array($subtitle, $subtitleSize, false);
    }
    // The lines in the middle of the band: from the top of the first capital letter to the last baseline
    $baselines = array();
    $baseline = 0.72 * $lines[0][1];
    foreach ($lines as $index => $line)
    {
      if ($index > 0)
      {
        $baseline += $line[2] ? 1.2 * $line[1] : 0.3 * $lines[$index - 1][1] + 0.95 * $line[1];
      }
      $baselines[] = $baseline;
    }
    $offset = $top + ($bandBottom - $top - $baseline) / 2;
    $texts = '';
    $textRight = $titleX;
    foreach ($lines as $index => $line)
    {
      $texts .= $this->text($titleX, $offset + $baselines[$index], $line[0], $line[1], $line[2], false);
      $textRight = max($textRight, $titleX + mapExportTextWidth($line[0], $line[1], $line[2]));
    }

    // The stars, the pattern of the original over the whole width, not under the shield or the texts
    $avoid = array(
      array($left, $left + (self::LOGO_X + self::LOGO_WIDTH + 1) * $f),
      array($titleX - 2 * $f, $textRight + 2 * $f),
      array($scaleLeft - 2 * $f, $right)
    );
    $pattern = self::STAR_PATTERN_WIDTH * $f;
    for ($offset = 0; $offset < $right - $left; $offset += $pattern)
    {
      foreach (self::$stars as $star)
      {
        $x0 = $left + $offset + $star[0] * $f;
        $x1 = $left + $offset + $star[2] * $f;
        if ($x1 > $right - 1.5 * $f)
        {
          continue;
        }
        foreach ($avoid as $range)
        {
          if ($x1 > $range[0] && $x0 < $range[1])
          {
            continue 2;
          }
        }
        $svg .= '<path fill="#ffffff" d="' . $this->place($star[4], $left + $offset, $top, $f) . '"/>';
      }
    }
    $svg .= $texts . $scale;

    // The shield
    $logoX = $left + self::LOGO_X * $f;
    $logoY = $top + self::LOGO_Y * $f;
    // White under it and 0.8 mm white around it, the same as between the shield and the band in the original
    $svg .= '<path fill="#ffffff" stroke="#ffffff" stroke-width="' . $n(2 * self::LOGO_EDGE * $f) . '" stroke-linejoin="round" d="' .
            $this->place(self::$logoWhite, $logoX, $logoY, $f) . '"/>';
    $svg .= '<path fill="' . self::NAVY . '" fill-rule="evenodd" d="' . $this->place(self::$logoNavy, $logoX, $logoY, $f) . '"/>';
    $svg .= '<path fill="' . self::RED . '" fill-rule="evenodd" d="' . $this->place(self::$logoRed, $logoX, $logoY, $f) . '"/>';

    // What is paid (smaller when it is long, only cut when it is very long), and the web site
    $site = 'www.okorion.com';
    $size = 5.15 * $f;
    $baseline = $bottom - 1.42 * $f;
    $textLeft = $left + 2.58 * $f;
    $siteRight = $right - 2.56 * $f;
    $paymentWidth = $siteRight - mapExportTextWidth($site, $size, true) - 6 * $f - $textLeft;
    $payment = $iInfo['payment'] . ($iInfo['paymentId'] == '' ? '' : ' · ' . $iInfo['paymentId']);
    list($paymentLines, $paymentSize) = mapExportFitLines(array($payment), $size, 2.4 * $f, true, $paymentWidth);
    $svg .= $this->text($textLeft, $baseline, $paymentLines[0], $paymentSize, true, true);
    $svg .= $this->text($siteRight, $baseline, $site, $size, true, true, 'end');
    return $svg;
  }
}
?>
